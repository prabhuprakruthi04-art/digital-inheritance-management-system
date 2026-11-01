/**
 * DIMS Client-Side AES-256-GCM Encryption Service
 * 
 * Provides authenticated client-side encryption using the native Web Cryptography API.
 * Ensures unencrypted data is never sent over the wire or stored on IPFS.
 */

const bufferToHex = (buffer) => {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

export const hexToBuffer = (hexString) => {
  const bytes = new Uint8Array(hexString.length / 2);
  for (let i = 0; i < hexString.length; i += 2) {
    bytes[i / 2] = parseInt(hexString.substr(i, 2), 16);
  }
  return bytes.buffer;
};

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

export default {
  encryptFileClient,
  hexToBuffer,
};
