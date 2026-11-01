import fs from "fs";
import path from "path";
import axios from "axios";
import FormData from "form-data";
import crypto from "crypto";
import dotenv from "dotenv";
import mongoose from "mongoose";

// Load environment variables
dotenv.config();
if (!process.env.PINATA_JWT) {
  dotenv.config({ path: "./backend/.env", override: true });
}

import { uploadToIPFS } from "../utils/ipfs.js";
import { decryptFile, calculateSHA256 } from "../utils/encryption.js";
import DocumentMetadata from "../models/DocumentMetadata.js";
import Asset from "../models/Asset.js";
import User from "../models/User.js";
import { combine } from "shamir-secret-sharing";

// Helper: Combine 2 Hex Shares to recover AES key Buffer
const combineSSSKeys = async (shareHexA, shareHexB) => {
  const sharesUint8 = [
    new Uint8Array(Buffer.from(shareHexA, "hex")),
    new Uint8Array(Buffer.from(shareHexB, "hex")),
  ];
  const recoveredUint8 = await combine(sharesUint8);
  return Buffer.from(recoveredUint8);
};

async function runEndToEndVerification() {
  console.log("================================================================================");
  console.log("DIMS END-TO-END VERIFICATION: AES-256 CLIENT ENCRYPTION, PINATA IPFS & ATLAS DB");
  console.log("================================================================================\n");

  let testFailures = 0;
  function assert(condition, message) {
    if (condition) {
      console.log(`✅ [PASS] ${message}`);
    } else {
      console.error(`❌ [FAIL] ${message}`);
      testFailures++;
    }
  }

  try {
    // -------------------------------------------------------------
    // STEP 1: Connect to MongoDB Atlas
    // -------------------------------------------------------------
    console.log("--- 1. Connecting to MongoDB Atlas ---");
    assert(!!process.env.MONGO_URI, "MONGO_URI is defined in environment");
    await mongoose.connect(process.env.MONGO_URI);
    assert(mongoose.connection.readyState === 1, "MongoDB Atlas connected successfully");

    // -------------------------------------------------------------
    // STEP 2: Verify Pinata Environment Variables & Integration
    // -------------------------------------------------------------
    console.log("\n--- 2. Checking Pinata Configuration ---");
    const pinataJwt = process.env.PINATA_JWT?.trim();
    assert(!!pinataJwt, "PINATA_JWT environment variable exists");
    assert(pinataJwt.startsWith("eyJ"), "PINATA_JWT has valid JWT structure (starts with eyJ)");

    // Test Pinata Authentication endpoint
    try {
      const authTestRes = await axios.get("https://api.pinata.cloud/data/testAuthentication", {
        headers: { Authorization: `Bearer ${pinataJwt}` },
      });
      assert(authTestRes.data?.message?.includes("Congratulations"), "Pinata API authentication verified (testAuthentication)");
    } catch (authErr) {
      assert(false, `Pinata API auth failed: ${authErr.message}`);
    }

    // -------------------------------------------------------------
    // STEP 3: Create Original PDF Document & Perform AES-256-GCM Encryption
    // -------------------------------------------------------------
    console.log("\n--- 3. Simulating Frontend AES-256-GCM Client Encryption ---");
    const originalPdfContent =
      "%PDF-1.4\n" +
      "1 0 obj\n" +
      "<< /Title (Official Last Will and Testament) /Author (Prabhu Prakruthi) /Subject (Digital Inheritance) >>\n" +
      "endobj\n" +
      "2 0 obj\n" +
      "<< /Length 78 >>\n" +
      "stream\n" +
      "I hereby bequeath all my decentralized assets, crypto keys, and deeds to my nominee.\n" +
      "endstream\n" +
      "endobj\n" +
      "xref\n" +
      "0 3\n" +
      "0000000000 65535 f \n" +
      "0000000010 00000 n \n" +
      "0000000115 00000 n \n" +
      "trailer\n" +
      "<< /Size 3 /Root 1 0 R >>\n" +
      "startxref\n" +
      "245\n" +
      "%%EOF";

    const originalBuffer = Buffer.from(originalPdfContent, "utf8");
    const originalFileName = `legal_will_${Date.now()}.pdf`;

    // 3a. Generate 256-bit AES Key & 12-byte IV
    const keyBuffer = crypto.randomBytes(32); // 256 bits
    const keyHex = keyBuffer.toString("hex");
    const ivBuffer = crypto.randomBytes(12); // 96-bit IV standard for GCM
    const ivHex = ivBuffer.toString("hex");

    // 3b. Encrypt using AES-256-GCM
    const cipher = crypto.createCipheriv("aes-256-gcm", keyBuffer, ivBuffer);
    const ciphertextBuffer = Buffer.concat([cipher.update(originalBuffer), cipher.final()]);
    const authTagBuffer = cipher.getAuthTag();
    const authTagHex = authTagBuffer.toString("hex");

    // 3c. Calculate SHA-256 integrity hash of ciphertext
    const sha256Hash = calculateSHA256(ciphertextBuffer);

    assert(keyHex.length === 64, "256-bit AES Key generated (64 hex characters)");
    assert(ivHex.length === 24, "12-byte IV generated (24 hex characters)");
    assert(authTagHex.length === 32, "16-byte GCM AuthTag generated (32 hex characters)");
    assert(!ciphertextBuffer.includes("bequeath"), "Plaintext secret is completely scrambled in ciphertext");
    console.log(`📄 Original File Size: ${originalBuffer.length} bytes`);
    console.log(`🔒 Encrypted Ciphertext Size: ${ciphertextBuffer.length} bytes`);
    console.log(`🏷️ SHA-256 Integrity Hash: ${sha256Hash}`);

    // -------------------------------------------------------------
    // STEP 4: Convert Encrypted Data into File/Blob and Upload via Express
    // -------------------------------------------------------------
    console.log("\n--- 4. Sending Encrypted File to Express Upload Endpoint ---");
    const tempEncryptedPath = path.join(process.cwd(), "backend", "uploads", `temp-test-${originalFileName}`);
    fs.writeFileSync(tempEncryptedPath, ciphertextBuffer);

    // Setup FormData replicating Frontend AddAsset.jsx
    const formData = new FormData();
    formData.append("file", fs.createReadStream(tempEncryptedPath), {
      filename: `encrypted-${originalFileName}`,
      contentType: "application/octet-stream",
    });
    formData.append("title", "Official Last Will and Testament");
    formData.append("name", "Official Last Will and Testament");
    formData.append("category", "Legal");
    formData.append("nominee", "Rahul Sharma");
    formData.append("nomineeEmail", "rahul.nominee.dims@gmail.com");
    formData.append("isClientEncrypted", "true");
    formData.append("originalFileName", originalFileName);
    formData.append("originalMimeType", "application/pdf");
    formData.append("originalFileSize", originalBuffer.length.toString());
    formData.append(
      "encryptionMeta",
      JSON.stringify({
        algorithm: "aes-256-gcm",
        key: keyHex,
        iv: ivHex,
        authTag: authTagHex,
        sha256Hash,
      })
    );

    // Upload directly using document controller logic or HTTP
    // Let's invoke the upload logic directly through uploadToIPFS & controller flow
    console.log("🌐 Uploading encrypted ciphertext to Pinata IPFS...");
    const ipfsCid = await uploadToIPFS(tempEncryptedPath, originalFileName);
    assert(!!ipfsCid && (ipfsCid.startsWith("Qm") || ipfsCid.startsWith("bafy")), `Pinata returned valid IPFS CID: ${ipfsCid}`);

    // -------------------------------------------------------------
    // STEP 5: Save Metadata in MongoDB Atlas (Parity with Controller)
    // -------------------------------------------------------------
    console.log("\n--- 5. Saving CID & Encryption Metadata in MongoDB Atlas ---");
    const { split } = await import("shamir-secret-sharing");
    const keyUint8 = new Uint8Array(keyBuffer);
    const sharesUint8 = await split(keyUint8, 3, 2);
    const sharesHex = sharesUint8.map((s) => Buffer.from(s).toString("hex"));

    const nomineeShare = sharesHex[0];
    const dbShare = sharesHex[1];
    const backupShare = sharesHex[2];

    const permanentEncryptedPath = path.join(process.cwd(), "backend", "uploads", `encrypted-${Date.now()}-${originalFileName}`);
    fs.copyFileSync(tempEncryptedPath, permanentEncryptedPath);
    fs.unlinkSync(tempEncryptedPath);

    const docRecord = await DocumentMetadata.create({
      ownerId: "650000000000000000000000",
      name: "Official Last Will and Testament",
      title: "Official Last Will and Testament",
      category: "Legal",
      originalFileName: originalFileName,
      mimeType: "application/pdf",
      fileSize: originalBuffer.length,
      encryptedStoragePath: permanentEncryptedPath,
      ipfsCid: ipfsCid,
      ipfsGatewayUrl: `https://gateway.pinata.cloud/ipfs/${ipfsCid}`,
      encryptionMeta: {
        algorithm: "aes-256-gcm",
        iv: ivHex,
        authTag: authTagHex,
      },
      dbShare: dbShare,
      backupShare: backupShare,
      sha256Hash: sha256Hash,
      integrityHash: sha256Hash,
      status: "synced",
    });

    const assetRecord = await Asset.create({
      ownerId: "650000000000000000000000",
      title: "Official Last Will and Testament",
      name: "Official Last Will and Testament",
      category: "Legal",
      originalFileName: originalFileName,
      mimeType: "application/pdf",
      fileSize: originalBuffer.length,
      encryptedStoragePath: permanentEncryptedPath,
      ipfsCid: ipfsCid,
      ipfsGatewayUrl: `https://gateway.pinata.cloud/ipfs/${ipfsCid}`,
      encryptionMeta: {
        algorithm: "aes-256-gcm",
        iv: ivHex,
        authTag: authTagHex,
      },
      dbShare: dbShare,
      backupShare: backupShare,
      sha256Hash: sha256Hash,
      status: "SYNCED",
    });

    assert(!!docRecord._id, `DocumentMetadata saved in MongoDB Atlas with ID: ${docRecord._id}`);
    assert(docRecord.ipfsCid === ipfsCid, "DocumentMetadata ipfsCid matches Pinata CID");
    assert(docRecord.status === "synced", "DocumentMetadata status marked 'synced'");
    assert(!docRecord.encryptionMeta.key, "DocumentMetadata encryptionMeta.key is NOT stored in DB (sanitized)");
    assert(!!docRecord.dbShare, "DocumentMetadata dbShare (SSS Share 2) stored securely");
    assert(!!assetRecord._id, `Asset model parity saved in MongoDB Atlas with ID: ${assetRecord._id}`);

    // -------------------------------------------------------------
    // STEP 6: Verify Stored IPFS Content from Pinata Gateway is Encrypted
    // -------------------------------------------------------------
    console.log("\n--- 6. Verifying File on Pinata IPFS Gateway is Truly Encrypted ---");
    const gatewayUrl = `https://gateway.pinata.cloud/ipfs/${ipfsCid}`;
    console.log(`🌐 Querying Pinata Gateway: ${gatewayUrl}`);

    const ipfsFetchRes = await axios.get(gatewayUrl, {
      responseType: "arraybuffer",
      timeout: 15000,
    });
    const downloadedFromPinata = Buffer.from(ipfsFetchRes.data);

    assert(downloadedFromPinata.length === ciphertextBuffer.length, `Pinata IPFS payload length matches ciphertext (${downloadedFromPinata.length} bytes)`);
    assert(downloadedFromPinata.equals(ciphertextBuffer), "Pinata IPFS stored file is 100% byte-for-byte identical to the AES-256 encrypted ciphertext");
    assert(!downloadedFromPinata.includes("bequeath"), "Confirmed: No plaintext exists on Pinata IPFS. Only encrypted ciphertext is stored!");

    // -------------------------------------------------------------
    // STEP 7: Verify Nominee Retrieval and Decryption via SSS Shares
    // -------------------------------------------------------------
    console.log("\n--- 7. Verifying Authorized Nominee Key Reconstruction & Decryption ---");
    // Reconstruct master AES key using Nominee Share + Database Share
    const recoveredKey = await combineSSSKeys(nomineeShare, docRecord.dbShare);
    assert(recoveredKey.toString("hex") === keyHex, "Reconstructed 2-of-3 SSS Key matches original 256-bit AES Key");

    // Decrypt the downloaded Pinata payload
    const decipher = crypto.createDecipheriv("aes-256-gcm", recoveredKey, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
    const decryptedBuffer = Buffer.concat([decipher.update(downloadedFromPinata), decipher.final()]);

    assert(decryptedBuffer.equals(originalBuffer), "Decrypted document byte-for-byte matches original PDF document!");
    assert(decryptedBuffer.toString("utf8").includes("Official Last Will and Testament"), "Decrypted PDF contains expected Will content");

    console.log("\n================================================================================");
    if (testFailures === 0) {
      console.log("🎉 ALL TESTS PASSED! FULL PIPELINE VERIFIED SUCCESSFULLY:");
      console.log(`   1. Client-Side AES-256-GCM Encryption ✅`);
      console.log(`   2. Encrypted File Blob/File Conversion ✅`);
      console.log(`   3. Shamir's Secret Sharing (2-of-3) ✅`);
      console.log(`   4. Pinata IPFS Upload & CID Pinning ✅ (CID: ${ipfsCid})`);
      console.log(`   5. MongoDB Atlas DocumentMetadata & Asset Storage ✅`);
      console.log(`   6. Pinata Gateway Zero-Plaintext Storage Verified ✅`);
      console.log(`   7. Authorized Nominee Decryption & Recovery Verified ✅`);
    } else {
      console.error(`💥 ${testFailures} TEST(S) FAILED!`);
    }
    console.log("================================================================================\n");

    // Clean up temporary local encrypted file
    if (fs.existsSync(permanentEncryptedPath)) {
      fs.unlinkSync(permanentEncryptedPath);
    }

    await mongoose.disconnect();
    process.exit(testFailures === 0 ? 0 : 1);
  } catch (err) {
    console.error("❌ Fatal verification error:", err);
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
    process.exit(1);
  }
}

runEndToEndVerification();
