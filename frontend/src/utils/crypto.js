/**
 * DIMS Client-Side Cryptographic Service (Web Cryptography API)
 * 
 * Provides high-performance, authenticated AES-256-GCM encryption and decryption
 * directly inside the browser using native crypto.subtle.
 * Ensures zero exposure of unencrypted files to unauthorized networks or devices.
 */

export const bufferToHex = (buffer) => {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

export const hexToBuffer = (hexString) => {
  const cleanHex = (hexString || "").replace(/^0x/i, "").trim();
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = parseInt(cleanHex.substr(i, 2), 16);
  }
  return bytes.buffer;
};

/**
 * Calculates SHA-256 integrity hash of an ArrayBuffer or Blob in browser
 */
export async function calculateClientSHA256(data) {
  const crypto = window.crypto || window.msCrypto;
  let buffer;
  if (data instanceof Blob || data instanceof File) {
    buffer = await data.arrayBuffer();
  } else if (data instanceof ArrayBuffer) {
    buffer = data;
  } else if (data instanceof Uint8Array) {
    buffer = data.buffer;
  } else {
    buffer = new TextEncoder().encode(String(data));
  }
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return "0x" + bufferToHex(digest);
}

/**
 * Encrypts a File or Blob on the client before network transmission using AES-256-GCM.
 * Converts the resulting ciphertext into a valid W3C Blob/File.
 * 
 * @param {File|Blob} file Plaintext file to encrypt
 * @returns {Promise<{
 *   encryptedFile: File,
 *   encryptedBlob: Blob,
 *   encryptionMeta: { algorithm: string, key: string, iv: string, authTag: string, sha256Hash: string },
 *   sha256Hash: string,
 *   originalFileName: string,
 *   originalSize: number,
 *   originalType: string
 * }>}
 */
export async function encryptFileClient(file) {
  if (!file) {
    throw new Error("No file provided for client-side encryption.");
  }

  const crypto = window.crypto || window.msCrypto;
  if (!crypto || !crypto.subtle) {
    throw new Error("Web Cryptography API (crypto.subtle) is not supported in this browser environment.");
  }

  const originalFileName = file.name || "document.pdf";
  const originalSize = file.size;
  const originalType = file.type || "application/pdf";

  console.log("\n================= CLIENT-SIDE AES-256 ENCRYPTION =================");
  console.log(`📄 Encrypting Original File: ${originalFileName}`);
  console.log(`📊 Size: ${originalSize} bytes (${(originalSize / 1024).toFixed(2)} KB)`);
  console.log(`🏷️ MIME Type: ${originalType}`);

  // 1. Generate cryptographically random 256-bit (32-byte) AES key
  const key = await crypto.subtle.generateKey(
    {
      name: "AES-GCM",
      length: 256,
    },
    true,
    ["encrypt", "decrypt"]
  );

  // Export raw key to hex string for Shamir's Secret Sharing (2-of-3 threshold)
  const rawKey = await crypto.subtle.exportKey("raw", key);
  const keyHex = bufferToHex(rawKey);

  // 2. Generate 12-byte (96-bit) standard IV for AES-GCM
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ivHex = bufferToHex(iv);

  console.log(`🔑 Generated 256-bit AES Key: ${keyHex.substring(0, 12)}... (64 hex characters)`);
  console.log(`🎲 Generated 96-bit IV: ${ivHex}`);

  // 3. Read file contents into an ArrayBuffer
  const fileBuffer = await file.arrayBuffer();

  // 4. Encrypt using AES-256-GCM (128-bit authentication tag)
  const encryptedResult = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      tagLength: 128,
    },
    key,
    fileBuffer
  );

  // In Web Crypto AES-GCM, the result contains [ciphertext + 16-byte authTag]
  const encryptedBytes = new Uint8Array(encryptedResult);
  const authTagLength = 16;
  const ciphertextLength = encryptedBytes.length - authTagLength;

  const ciphertext = encryptedResult.slice(0, ciphertextLength);
  const authTag = encryptedResult.slice(ciphertextLength);

  const authTagHex = bufferToHex(authTag);

  // 5. Compute SHA-256 integrity hash of ciphertext
  const sha256Buffer = await crypto.subtle.digest("SHA-256", ciphertext);
  const sha256Hash = "0x" + bufferToHex(sha256Buffer);

  console.log(`🔒 Authenticated Ciphertext Size: ${ciphertext.byteLength} bytes`);
  console.log(`🏷️ GCM Auth Tag: ${authTagHex}`);
  console.log(`🔍 SHA-256 Integrity Hash: ${sha256Hash}`);

  // 6. Convert encrypted ciphertext into a valid Blob and File
  const encryptedBlob = new Blob([ciphertext], { type: "application/octet-stream" });
  const encryptedFileName = `encrypted-${Date.now()}-${originalFileName}`;
  const encryptedFile = new File([encryptedBlob], encryptedFileName, {
    type: "application/octet-stream",
    lastModified: Date.now(),
  });

  console.log(`✅ Valid Encrypted File created: ${encryptedFile.name} (${encryptedFile.size} bytes)`);
  console.log("==================================================================\n");

  const encryptionMeta = {
    algorithm: "aes-256-gcm",
    key: keyHex,
    iv: ivHex,
    authTag: authTagHex,
    sha256Hash,
  };

  return {
    encryptedFile,
    encryptedBlob,
    encryptionMeta,
    sha256Hash,
    originalFileName,
    originalSize,
    originalType,
  };
}

/**
 * Decrypts an encrypted payload (Blob, File, or ArrayBuffer) directly on the client machine
 * using the reconstructed 256-bit AES master key, IV, and Authentication Tag.
 * 
 * Works consistently across different devices and browsers using the W3C Web Cryptography API.
 * 
 * @param {Blob|File|ArrayBuffer|Uint8Array} encryptedData Ciphertext binary data
 * @param {string} keyHex 64-hex character (32-byte) AES master key reconstructed via Shamir's SSS
 * @param {string} ivHex 24-hex character (12-byte) standard AES-GCM IV
 * @param {string} authTagHex 32-hex character (16-byte) GCM authentication tag
 * @param {string} [mimeType="application/octet-stream"] Target MIME type for the decrypted Blob
 * @returns {Promise<{ decryptedBuffer: ArrayBuffer, decryptedBlob: Blob }>}
 */
export async function decryptFileClient(encryptedData, keyHex, ivHex, authTagHex, mimeType = "application/octet-stream") {
  if (!encryptedData) {
    throw new Error("No encrypted data provided for client-side decryption.");
  }

  const cleanKeyHex = (keyHex || "").replace(/^0x/i, "").trim();
  const cleanIvHex = (ivHex || "").replace(/^0x/i, "").trim();
  const cleanAuthTagHex = (authTagHex || "").replace(/^0x/i, "").trim();

  if (!cleanKeyHex || cleanKeyHex.length !== 64) {
    throw new Error(
      `Invalid AES-256 decryption key length (${cleanKeyHex?.length || 0} hex characters). Expected a 64-character (256-bit) hex key.`
    );
  }
  if (!/^[0-9a-fA-F]{24}$/.test(cleanIvHex)) {
  throw new Error("Invalid AES-GCM IV. Expected exactly 24 hexadecimal characters.");
}

if (!/^[0-9a-fA-F]{32}$/.test(cleanAuthTagHex)) {
  throw new Error("Invalid AES-GCM authentication tag. Expected exactly 32 hexadecimal characters.");
}

if (!/^[0-9a-fA-F]{64}$/.test(cleanKeyHex)) {
  throw new Error("Invalid AES-256 key.");
}

  const crypto = window.crypto || window.msCrypto;
  if (!crypto || !crypto.subtle) {
    throw new Error("Web Cryptography API (crypto.subtle) is not supported in this browser environment.");
  }

  console.log("\n================= CLIENT-SIDE AES-256-GCM DECRYPTION =================");
  console.log("🔑 AES-256 master key received for decryption.");
  console.log(`🎲 IV: ${cleanIvHex}`);
  console.log(`🏷️ AuthTag: ${cleanAuthTagHex || "Embedded in payload"}`);
  console.log(`📄 Target MIME Type: ${mimeType}`);

  // 1. Import raw AES key
  const keyRawBuffer = hexToBuffer(cleanKeyHex);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyRawBuffer,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  // 2. Prepare 12-byte IV Uint8Array
  const ivBuffer = new Uint8Array(hexToBuffer(cleanIvHex));

  // 3. Extract bytes from encryptedData
  let cipherBytes;
  if (encryptedData instanceof Blob || encryptedData instanceof File) {
    const ab = await encryptedData.arrayBuffer();
    cipherBytes = new Uint8Array(ab);
  } else if (encryptedData instanceof ArrayBuffer) {
    cipherBytes = new Uint8Array(encryptedData);
  } else if (encryptedData instanceof Uint8Array) {
    cipherBytes = encryptedData;
  } else {
    throw new Error("Unsupported encrypted payload type. Expected Blob, File, ArrayBuffer, or Uint8Array.");
  }

  if (cipherBytes.byteLength === 0) {
    throw new Error("Encrypted payload is empty (0 bytes).");
  }

  console.log(`📊 Input Ciphertext Size: ${cipherBytes.byteLength} bytes`);

  let decryptedBuffer = null;
  let lastDecryptionError = null;

  // 4. Web Crypto AES-GCM decrypt expects [ciphertext + 16-byte authTag].
  // If authTag was sent separately, concatenate ciphertext + authTag.
  if (cleanAuthTagHex) {
    try {
      const authTagBytes = new Uint8Array(hexToBuffer(cleanAuthTagHex));
      const combined = new Uint8Array(cipherBytes.length + authTagBytes.length);
      combined.set(cipherBytes, 0);
      combined.set(authTagBytes, cipherBytes.length);

      decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: ivBuffer,
          tagLength: 128,
        },
        cryptoKey,
        combined
      );
      console.log("✅ Authenticated GCM decryption succeeded (concatenated tag mode).");
    } catch (err) {
      lastDecryptionError = err;
      console.warn("Notice: Concatenated tag decryption attempted, trying raw payload:", err.message);
    }
  }

  // If separate tag failed or was not provided, attempt decrypting raw cipherBytes
  // (handles cases where authTag is already at the end of the ciphertext stream)
  if (!decryptedBuffer) {
    try {
      decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: ivBuffer,
          tagLength: 128,
        },
        cryptoKey,
        cipherBytes
      );
      console.log("✅ Authenticated GCM decryption succeeded (embedded tag mode).");
    } catch (err) {
      console.error("❌ Client-side AES-GCM decryption failed:", err);
      throw new Error(
        `Decryption failed on this machine: Authentication Tag mismatch or corrupted key. (${lastDecryptionError?.message || err.message})`
      );
    }
  }

  console.log(`🎉 Decrypted Output Size: ${decryptedBuffer.byteLength} bytes`);
  console.log("======================================================================\n");

  // 5. Wrap decrypted ArrayBuffer into a W3C Blob with the original MIME type
  const decryptedBlob = new Blob([decryptedBuffer], {
    type: mimeType || "application/octet-stream",
  });

  return {
    decryptedBuffer,
    decryptedBlob,
  };
}

export default {
  encryptFileClient,
  decryptFileClient,
  calculateClientSHA256,
  hexToBuffer,
  bufferToHex,
};
