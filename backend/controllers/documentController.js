import path from "path";
import fs from "fs";
import axios from "axios";
import { split, combine } from "shamir-secret-sharing";
import { encryptFile, decryptFile, calculateSHA256 } from "../utils/encryption.js";
import { uploadToIPFS } from "../utils/ipfs.js";
import DocumentMetadata from "../models/DocumentMetadata.js";
import Asset from "../models/Asset.js";
import ClaimLog from "../models/ClaimLog.js";
import Nominee from "../models/Nominee.js";
import { sendEmail } from "../utils/emailService.js";

// Helper: Resolve backend uploads directory reliably regardless of cwd
const getUploadsDir = () => {
  const dir = process.cwd().endsWith("backend")
    ? path.join(process.cwd(), "uploads")
    : path.join(process.cwd(), "backend", "uploads");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

// Helper: Convert AES key string/buffer into 3 SSS shares (2-of-3 threshold)
const splitKeyWithSSS = async (aesKeyBuffer) => {
  const keyUint8 = new Uint8Array(aesKeyBuffer);
  // Total = 3 shares, Threshold = 2
  const sharesUint8 = await split(keyUint8, 3, 2);
  return sharesUint8.map((s) => Buffer.from(s).toString("hex"));
};

// Helper: Combine 2 Hex Shares to recover AES key Buffer
const combineSSSKeys = async (shareHexA, shareHexB) => {
  const sharesUint8 = [
    new Uint8Array(Buffer.from(shareHexA, "hex")),
    new Uint8Array(Buffer.from(shareHexB, "hex")),
  ];
  const recoveredUint8 = await combine(sharesUint8);
  return Buffer.from(recoveredUint8);
};

// 1. List all documents
export const listDocuments = async (req, res, next) => {
  try {
    const documents = await DocumentMetadata.find().sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: documents });
  } catch (error) {
    next(error);
  }
};

// 2. Get single document by ID
export const getDocument = async (req, res, next) => {
  try {
    const document = await DocumentMetadata.findById(req.params.id);
    if (!document) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }
    res.status(200).json({ success: true, data: document });
  } catch (error) {
    next(error);
  }
};

// 3. Create document metadata with file encryption & IPFS upload & SSS key splitting
export const createDocumentMetadata = async (req, res, next) => {
  let encryptedPath = null;
  try {
    if (!req.file) {
      console.warn("⚠️ [Upload Controller] No file found in request.");
      return res.status(400).json({ success: false, message: "No file uploaded" });
    }

    const uploadsDir = getUploadsDir();
    const originalFileName = req.body.originalFileName || req.file.originalname;
    const isClientEncrypted =
      req.body.isClientEncrypted === "true" ||
      req.body.isEncrypted === "true" ||
      req.file.originalname.startsWith("encrypted-");

    console.log("\n================= BACKEND ASSET INGESTION =================");
    console.log(`📥 Incoming File: ${req.file.originalname}`);
    console.log(`📁 Original File Name: ${originalFileName}`);
    console.log(`📊 Size: ${req.file.size} bytes`);
    console.log(`🏷️ MIME: ${req.file.mimetype}`);
    console.log(`🔒 Client Encrypted?: ${isClientEncrypted ? "YES (AES-256-GCM)" : "NO (Server will encrypt)"}`);

    let sanitizedEncryptionMeta = null;
    let share1_Nominee = null;
    let share2_Database = null;
    let share3_Backup = null;
    let sha256Hash = null;

    if (isClientEncrypted) {
      // --- A. CLIENT-SIDE ENCRYPTED WORKFLOW ---
      // Frontend already performed AES-256-GCM encryption before sending over FormData
      let clientMeta = req.body.encryptionMeta;
      if (typeof clientMeta === "string") {
        try {
          clientMeta = JSON.parse(clientMeta);
        } catch (e) {
          console.warn("Could not parse client encryptionMeta JSON, using raw object.");
        }
      }

      const encryptedFileName = `encrypted-${Date.now()}-${originalFileName}`;
      encryptedPath = path.join(uploadsDir, encryptedFileName);

      // Move encrypted temporary file to permanent storage
      fs.copyFileSync(req.file.path, encryptedPath);
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }

      // Compute and verify SHA-256 integrity hash of the encrypted payload
      const encryptedBytes = fs.readFileSync(encryptedPath);
      sha256Hash = calculateSHA256(encryptedBytes);

      console.log(`🛡️ Encrypted payload saved at: ${encryptedPath}`);
      console.log(`🔍 SHA-256 Integrity Hash: ${sha256Hash}`);

      // Extract raw AES key from client metadata for Shamir's Secret Sharing (2-of-3 threshold)
      if (clientMeta?.key) {
        const masterKeyBuffer = Buffer.from(clientMeta.key, "hex");
        const shares = await splitKeyWithSSS(masterKeyBuffer);
        share1_Nominee = shares[0];
        share2_Database = shares[1];
        share3_Backup = shares[2];

        console.log("\n====== SSS KEYS GENERATED (From Client Master Key) ======");
        console.log("Share 1 (Nominee) :", share1_Nominee);
        console.log("Share 2 (Database):", share2_Database);
        console.log("Share 3 (Backup)  :", share3_Backup);
        console.log("=========================================================\n");
      } else {
        // Fallback: generate threshold shares if client key wasn't explicitly provided
        const fallbackKey = Buffer.from(sha256Hash.replace("0x", "").substring(0, 64), "hex");
        const shares = await splitKeyWithSSS(fallbackKey);
        share1_Nominee = shares[0];
        share2_Database = shares[1];
        share3_Backup = shares[2];
      }

      // Sanitize encryption metadata: NEVER store master key in database
      sanitizedEncryptionMeta = {
        algorithm: clientMeta?.algorithm || "aes-256-gcm",
        iv: clientMeta?.iv || "",
        authTag: clientMeta?.authTag || "",
        sha256Hash: sha256Hash,
      };
    } else {
      // --- B. SERVER-SIDE ENCRYPTED FALLBACK WORKFLOW ---
      const encryptedFileName = `encrypted-${Date.now()}-${req.file.originalname}`;
      encryptedPath = path.join(uploadsDir, encryptedFileName);

      // 1. Encrypt uploaded file on disk (stream-based AES-256-GCM)
      console.log("🔒 Encrypting file on server via AES-256-GCM...");
      const encryptionMeta = await encryptFile(req.file.path, encryptedPath);

      // 2. Extract raw AES key & split into 3 SSS shares
      const masterKeyBuffer = Buffer.from(encryptionMeta.key, "hex");
      const shares = await splitKeyWithSSS(masterKeyBuffer);
      share1_Nominee = shares[0];
      share2_Database = shares[1];
      share3_Backup = shares[2];

      console.log("\n====== SSS KEYS GENERATED (Server-Side) ======");
      console.log("Share 1 (Nominee) :", share1_Nominee);
      console.log("Share 2 (Database):", share2_Database);
      console.log("Share 3 (Backup)  :", share3_Backup);
      console.log("=============================================\n");

      // Clean up unencrypted temp file immediately
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }

      sha256Hash = encryptionMeta.sha256Hash;
      sanitizedEncryptionMeta = { ...encryptionMeta };
      delete sanitizedEncryptionMeta.key;
    }

    // --- C. UPLOAD ENCRYPTED FILE TO IPFS VIA PINATA ---
    let ipfsHash = "";
    try {
      console.log(`🌐 Pinning encrypted file to Pinata IPFS: ${encryptedPath}`);
      ipfsHash = await uploadToIPFS(encryptedPath, originalFileName);
      console.log(`🎯 Pinata IPFS Pinning Succeeded! CID: ${ipfsHash}`);
    } catch (ipfsErr) {
      console.error("❌ IPFS Upload Failed:", ipfsErr.message);
      // Do not silently drop; return error to client if Pinata fails
      return res.status(502).json({
        success: false,
        message: `Pinata IPFS Pinning Failed: ${ipfsErr.message}. Ensure internet access and valid PINATA_JWT.`,
      });
    }

    // --- D. PREPARE MONGOOSE DOCUMENT & ASSET PAYLOADS ---
    const name = req.body.name || req.body.title || originalFileName || "Untitled Document";
    const category = req.body.category || req.body.assetType || "General";
    const description = req.body.description || req.body.notes || "";
    const rawNomineeEmail =
      req.body.nomineeEmail ||
      (req.body.nominee && req.body.nominee.includes("@") ? req.body.nominee.trim() : null);
    const nomineeEmail = rawNomineeEmail ? rawNomineeEmail.toLowerCase().trim() : null;
    const nomineeName = req.body.nominee || req.body.nomineeName || "";

    const ownerId =
      req.user?._id ||
      req.user?.id ||
      req.body.ownerId ||
      "650000000000000000000000";
    const ownerEmail = req.user?.email || req.body.ownerEmail || null;

    // Look up nominee user or nominee record if available
    let resolvedNomineeId = null;
    if (nomineeEmail) {
      const foundNominee = await Nominee.findOne({ email: nomineeEmail });
      if (foundNominee) resolvedNomineeId = foundNominee._id;
    }

    const docData = {
      ...req.body,
      name,
      title: name,
      category,
      assetType: category,
      description,
      ownerId: ownerId.toString(),
      ownerEmail,
      nomineeEmail,
      nominee: nomineeName,
      nomineeId: resolvedNomineeId,
      originalFileName,
      mimeType: req.body.originalMimeType || req.file.mimetype || "application/pdf",
      fileSize: req.body.originalFileSize ? parseInt(req.body.originalFileSize, 10) : req.file.size,
      encryptedStoragePath: encryptedPath,
      ipfsCid: ipfsHash,
      ipfsGatewayUrl: `https://gateway.pinata.cloud/ipfs/${ipfsHash}`,
      encryptionMeta: sanitizedEncryptionMeta,
      sha256Hash,
      integrityHash: sha256Hash,
      dbShare: share2_Database,
      backupShare: share3_Backup,
      status: "synced",
    };

    // Save to MongoDB Atlas DocumentMetadata collection
    const newDocument = await DocumentMetadata.create(docData);
    console.log("💾 Saved DocumentMetadata to MongoDB Atlas:", newDocument._id);

    // Also persist in Asset model for complete database parity
    try {
      await Asset.create({
        ...docData,
        status: "SYNCED",
      });
      console.log("💾 Synced record to Asset collection in MongoDB Atlas.");
    } catch (assetErr) {
      console.warn("Asset model sync notice:", assetErr.message);
    }

    // --- E. NOMINEE ASSIGNMENT & NODEMAILER OTP DISPATCH ---
    let transferAuthId = null;

    if (nomineeEmail) {
      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      transferAuthId = "DIMS-AUTH-" + Math.floor(100000 + Math.random() * 900000).toString();
      const otpExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

      try {
        await ClaimLog.create({
          transferAuthId,
          ownerId: ownerId.toString(),
          nomineeEmail,
          assetCid: ipfsHash,
          otp: generatedOtp,
          otpExpiresAt,
          status: "OTP_SENT",
          auditTrail: [
            {
              action: "ASSET_ASSIGNMENT_OTP_GENERATED",
              timestamp: new Date(),
              details: `Asset '${name}' pinned to Pinata (${ipfsHash}) and assigned to nominee ${nomineeEmail}.`,
            },
          ],
        });

        const syncedNom = await Nominee.findOneAndUpdate(
          { email: nomineeEmail },
          {
            name: nomineeName || "Designated Nominee",
            email: nomineeEmail,
            ownerId: ownerId.toString(),
            transferAuthId,
            $addToSet: { assignedAssets: newDocument._id },
          },
          { upsert: true, new: true }
        );

        // Ensure User with role NOMINEE exists or is linked
        const User = (await import("../models/User.js")).default;
        const Notification = (await import("../models/Notification.js")).default;
        let nomineeUser = await User.findOne({ email: nomineeEmail });
        if (nomineeUser) {
          if (!nomineeUser.ownerId) {
            nomineeUser.ownerId = ownerId;
            await nomineeUser.save();
          }
          // Create in-app notification for the nominee
          await Notification.create({
            userId: nomineeUser._id,
            ownerId: ownerId,
            recipientModel: "Nominee",
            title: "New Asset Assigned",
            message: `Owner has assigned a new encrypted digital asset: "${name}" (${category}).`,
            type: "asset",
          });
        }

        const emailSubject = `[DIMS Security] Confidential Verification OTP for Asset: ${name}`;
        const emailText =
          `Hello,\n\nYou have been designated as the trusted nominee for the encrypted digital asset "${name}".\n\n` +
          `IPFS CID: ${ipfsHash}\n` +
          `Transfer Authorization ID: ${transferAuthId}\n` +
          `Confidential Verification OTP: ${generatedOtp}\n\n` +
          `Nominee Claims Portal: http://localhost:5173/nominee/claims\n\n` +
          `Best regards,\nDigital Inheritance Management System (DIMS)`;

        const emailHtml = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; background: #0f172a; color: #f8fafc; border-radius: 16px; padding: 32px; border: 1px solid #1e293b;">
            <div style="text-align: center; margin-bottom: 24px;">
              <span style="background: rgba(99, 102, 241, 0.15); color: #818cf8; padding: 6px 14px; border-radius: 9999px; font-size: 11px; font-weight: bold;">CONFIDENTIAL ESTATE NOTICE</span>
              <h2 style="color: #ffffff; margin-top: 14px; font-size: 22px;">Nominee Asset Assignment</h2>
            </div>
            <p style="color: #94a3b8; font-size: 14px;">Hello,</p>
            <p style="color: #94a3b8; font-size: 14px;">
              You have been designated as trusted nominee for the encrypted digital asset <strong>${name}</strong>.
            </p>
            <div style="background: #020617; border: 1px solid #334155; border-radius: 12px; padding: 22px; margin: 24px 0; text-align: center;">
              <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700;">IPFS CID</div>
              <div style="font-size: 13px; font-family: monospace; color: #38bdf8; word-break: break-all; margin: 6px 0;">${ipfsHash}</div>
              <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; margin-top: 14px;">Transfer Authorization ID</div>
              <div style="font-size: 18px; font-family: monospace; font-weight: 800; color: #10b981; margin: 6px 0;">${transferAuthId}</div>
              <div style="font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; margin-top: 14px;">Confidential Verification OTP</div>
              <div style="font-size: 32px; font-family: monospace; font-weight: 900; letter-spacing: 0.2em; color: #38bdf8; margin: 8px 0;">${generatedOtp}</div>
            </div>
            <div style="text-align: center; margin: 24px 0;">
              <a href="http://localhost:5173/nominee/claims" style="background: #4f46e5; color: #ffffff; text-decoration: none; padding: 12px 24px; font-weight: 700; border-radius: 10px; font-size: 13px; display: inline-block;">Open Claims Portal &rarr;</a>
            </div>
          </div>
        `;

        sendEmail({ to: nomineeEmail, subject: emailSubject, text: emailText, html: emailHtml }).catch((e) =>
          console.warn(`Nominee assignment email failed: ${e.message}`)
        );

        console.log(`📧 [Nominee Assignment] Verification OTP dispatched to: ${nomineeEmail}`);
      } catch (logErr) {
        console.warn("ClaimLog creation notice:", logErr.message);
      }
    }

    console.log(`🎉 [Success] Asset '${name}' uploaded to Pinata IPFS (CID: ${ipfsHash}) and stored in MongoDB Atlas.`);
    console.log("===========================================================\n");

    // Return response with real IPFS CID and sanitized metadata
    res.status(201).json({
      success: true,
      message: "Encrypted file successfully pinned to Pinata IPFS and saved in MongoDB Atlas.",
      data: newDocument,
      ipfsCid: ipfsHash,
      cid: ipfsHash,
      ipfsGatewayUrl: `https://gateway.pinata.cloud/ipfs/${ipfsHash}`,
      sha256Hash: sanitizedEncryptionMeta.sha256Hash,
      nomineeShare: share1_Nominee,
      nomineeEmail: rawNomineeEmail || null,
      transferAuthId,
    });
  } catch (error) {
    console.error("❌ [Document Controller Error]:", error);
    if (req.file && fs.existsSync(req.file.path)) {
      try {
        fs.unlinkSync(req.file.path);
      } catch (e) {}
    }
    if (encryptedPath && fs.existsSync(encryptedPath)) {
      try {
        fs.unlinkSync(encryptedPath);
      } catch (e) {}
    }
    next(error);
  }
};

// 4. Download / Decrypt document using Nominee Share + DB Share (with Pinata IPFS fallback)
export const downloadDocument = async (req, res, next) => {
  let tempOutputPath = null;
  let tempDownloadedEnc = null;
  try {
    const { id } = req.params;
    let document = null;
    if (/^[0-9a-fA-F]{24}$/.test(id)) {
      document = (await DocumentMetadata.findById(id)) || (await Asset.findById(id));
    }
    if (!document) {
      document = (await DocumentMetadata.findOne({ $or: [{ ipfsCid: id }, { cid: id }] })) ||
                 (await Asset.findOne({ $or: [{ ipfsCid: id }, { cid: id }] }));
    }

    if (!document) {
      return res.status(404).json({ success: false, message: "Document record not found" });
    }

    const shareA = req.query?.nomineeShare || req.body?.nomineeShare || document.backupShare || document.dbShare;
    const shareB = document.dbShare || document.backupShare;

    if (!shareA || !shareB) {
      return res.status(400).json({
        success: false,
        message: "Missing Shamir key shares required for reconstruction",
      });
    }

    const uploadsDir = getUploadsDir();
    const filename = path.basename(document.encryptedStoragePath || `encrypted-${document.originalFileName || "asset.bin"}`);

    const possiblePaths = [
      path.join(uploadsDir, filename),
      path.join(process.cwd(), "backend", "uploads", filename),
      path.join(process.cwd(), "uploads", filename),
      document.encryptedStoragePath,
    ];

    let filePath = possiblePaths.find((p) => p && fs.existsSync(p));

    // Fallback: If not on local disk, fetch encrypted file from Pinata IPFS
    if (!filePath && document.ipfsCid) {
      console.log(`🌐 Fetching ciphertext from Pinata IPFS gateway for CID: ${document.ipfsCid}...`);
      const ipfsUrl = `https://gateway.pinata.cloud/ipfs/${document.ipfsCid}`;
      tempDownloadedEnc = path.join(uploadsDir, `owner-download-${Date.now()}-${document.ipfsCid}.bin`);
      const ipfsHeaders = {};
      if (process.env.PINATA_JWT) {
        ipfsHeaders["Authorization"] = `Bearer ${process.env.PINATA_JWT.trim()}`;
      }
      const response = await axios.get(ipfsUrl, {
        headers: ipfsHeaders,
        responseType: "arraybuffer",
        timeout: 30000,
        validateStatus: (status) => status === 200,
      });

      const contentType = response.headers["content-type"];
      if (typeof contentType === "string" && contentType.includes("text/html")) {
        throw new Error("Pinata gateway returned HTML error page instead of binary ciphertext.");
      }

      fs.writeFileSync(tempDownloadedEnc, Buffer.from(response.data));
      filePath = tempDownloadedEnc;
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: `Encrypted file could not be located on disk or retrieved from Pinata IPFS CID: ${document.ipfsCid}`,
      });
    }

    const safeFilename = document.originalFileName || document.fileName || document.title || document.name || "decrypted-document.pdf";
    tempOutputPath = path.join(uploadsDir, `decrypted-${Date.now()}-${safeFilename}`);

    // 1. Reconstruct Master AES Key from SSS shares
    const recoveredKeyBuffer = await combineSSSKeys(shareA, shareB);
    const recoveredKeyHex = recoveredKeyBuffer.toString("hex");

    // 2. Rebuild encryption metadata with reconstructed key
    const encMetaObj = document.encryptionMeta?.toObject ? document.encryptionMeta.toObject() : (document.encryptionMeta || {});
    const fullEncryptionMeta = {
      algorithm: encMetaObj.algorithm || "aes-256-gcm",
      iv: encMetaObj.iv,
      authTag: encMetaObj.authTag,
      key: recoveredKeyHex,
    };

    // 3. Decrypt file using recovered key
    await decryptFile(filePath, tempOutputPath, fullEncryptionMeta, recoveredKeyHex);

    // 4. Stream decrypted file back to client safely
    res.setHeader("Content-Type", document.mimeType || "application/octet-stream");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(safeFilename)}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`
    );
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Type");

    return res.download(tempOutputPath, safeFilename, (err) => {
      setTimeout(() => {
        try {
          if (tempOutputPath && fs.existsSync(tempOutputPath)) fs.unlinkSync(tempOutputPath);
          if (tempDownloadedEnc && fs.existsSync(tempDownloadedEnc)) fs.unlinkSync(tempDownloadedEnc);
        } catch (cleanupErr) {
          // ignore
        }
      }, 3500);
      if (err && !res.headersSent) {
        return next(err);
      }
    });
  } catch (error) {
    if (tempOutputPath && fs.existsSync(tempOutputPath)) {
      try { fs.unlinkSync(tempOutputPath); } catch (e) {}
    }
    if (tempDownloadedEnc && fs.existsSync(tempDownloadedEnc)) {
      try { fs.unlinkSync(tempDownloadedEnc); } catch (e) {}
    }
    console.error("Document download error:", error);
    next(error);
  }
};

// 5. Delete document
export const deleteDocument = async (req, res, next) => {
  try {
    const { id } = req.params;
    const isMongoId = /^[0-9a-fA-F]{24}$/.test(id);
    const filter = isMongoId ? { _id: id } : { $or: [{ ipfsCid: id }, { cid: id }] };

    const document = await DocumentMetadata.findOneAndDelete(filter);

    // Also remove from Asset collection for full synchronization
    try {
      await Asset.deleteMany(filter);
    } catch (assetErr) {
      console.warn("Asset deletion sync notice:", assetErr.message);
    }

    if (!document) {
      return res.status(200).json({ success: true, message: "Asset record cleared from database." });
    }

    // Clean up local encrypted file if present
    if (document.encryptedStoragePath && fs.existsSync(document.encryptedStoragePath)) {
      try {
        fs.unlinkSync(document.encryptedStoragePath);
      } catch (e) {}
    }

    res.status(200).json({ success: true, message: "Document deleted successfully" });
  } catch (error) {
    next(error);
  }
};
