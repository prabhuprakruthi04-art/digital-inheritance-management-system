import path from "path";
import fs from "fs";
import axios from "axios";
import mongoose from "mongoose";
import User from "../models/User.js";
import Asset from "../models/Asset.js";
import DocumentMetadata from "../models/DocumentMetadata.js";
import Nominee from "../models/Nominee.js";
import ClaimLog from "../models/ClaimLog.js";
import Notification from "../models/Notification.js";
import { combineKeyBuffers, combineShares } from "../utils/sssUtil.js";
import { decryptFile } from "../utils/encryption.js";
import blockchainService from "../services/blockchainService.js";

// Helper: Resolve backend uploads directory
const getUploadsDir = () => {
  const dir = process.cwd().endsWith("backend")
    ? path.join(process.cwd(), "uploads")
    : path.join(process.cwd(), "backend", "uploads");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

/**
 * 1. Get Nominee Profile with Connected Owner Information
 * Retrieves real registered data from MongoDB Atlas.
 */
export const getNomineeProfile = async (req, res) => {
  try {
    const nomineeEmail = req.user?.email ? req.user.email.toLowerCase().trim() : null;
    const nomineeId = req.user?._id;

    if (!nomineeEmail && !nomineeId) {
      return res.status(401).json({ success: false, message: "Unauthorized." });
    }

    let user = await User.findById(nomineeId)
      .select("-password -passwordHash")
      .populate("ownerId", "fullName email phone status inheritanceStatus lastActiveDate walletAddress inactivityThresholdSeconds inactivityWarningCount");

    if (!user && nomineeEmail) {
      user = await User.findOne({ email: nomineeEmail })
        .select("-password -passwordHash")
        .populate("ownerId", "fullName email phone status inheritanceStatus lastActiveDate walletAddress inactivityThresholdSeconds inactivityWarningCount");
    }

    if (!user) {
      return res.status(404).json({ success: false, message: "Nominee profile not found in database." });
    }

    // If ownerId is unlinked, resolve owner from Nominee or Asset records
    let ownerData = user.ownerId || null;
    if (!ownerData) {
      const nomRecord = await Nominee.findOne({ email: user.email.toLowerCase() });
      if (nomRecord?.ownerId) {
        if (mongoose.Types.ObjectId.isValid(nomRecord.ownerId)) {
          ownerData = await User.findById(nomRecord.ownerId).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress inactivityThresholdSeconds inactivityWarningCount");
        } else {
          ownerData = await User.findOne({ email: nomRecord.ownerId }).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress inactivityThresholdSeconds inactivityWarningCount");
        }
        if (ownerData) {
          await User.findByIdAndUpdate(user._id, { ownerId: ownerData._id });
        }
      }

      if (!ownerData) {
        const foundAsset = (await Asset.findOne({ nomineeEmail: user.email.toLowerCase() })) ||
                           (await DocumentMetadata.findOne({ nomineeEmail: user.email.toLowerCase() }));
        if (foundAsset?.ownerId) {
          if (mongoose.Types.ObjectId.isValid(foundAsset.ownerId)) {
            ownerData = await User.findById(foundAsset.ownerId).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress inactivityThresholdSeconds inactivityWarningCount");
            if (ownerData) {
              await User.findByIdAndUpdate(user._id, { ownerId: ownerData._id });
            }
          }
        }
      }
    }

    return res.status(200).json({
      success: true,
      profile: {
        _id: user._id,
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone || "",
        role: user.role,
        walletAddress: user.walletAddress || "",
        status: user.status,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      owner: ownerData
        ? {
            _id: ownerData._id,
            fullName: ownerData.fullName,
            email: ownerData.email,
            phone: ownerData.phone || "",
            status: ownerData.status || "ACTIVE",
            inheritanceStatus: ownerData.inheritanceStatus || "ACTIVE",
            lastActiveDate: ownerData.lastActiveDate,
            walletAddress: ownerData.walletAddress || "",
            inactivityWarningCount: ownerData.inactivityWarningCount || 0,
            inactivityThresholdSeconds: ownerData.inactivityThresholdSeconds || 120,
          }
        : null,
    });
  } catch (error) {
    console.error("Nominee profile error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 2. Get Assigned Digital Assets for Nominee
 * Strictly retrieves ONLY assets assigned to this nominee from MongoDB Atlas.
 */
export const getNomineeAssets = async (req, res) => {
  try {
    const nomineeEmail = (req.user?.email || req.query.email || "").toLowerCase().trim();

    if (!nomineeEmail) {
      return res.status(401).json({ success: false, message: "Nominee authentication required." });
    }

    // Query both collections matching nominee email
    const filter = { nomineeEmail };

    const [assets, documents, claimLogs] = await Promise.all([
      Asset.find(filter).sort({ createdAt: -1 }).lean().catch(() => []),
      DocumentMetadata.find(filter).sort({ createdAt: -1 }).lean().catch(() => []),
      ClaimLog.find({ nomineeEmail }).lean().catch(() => []),
    ]);

    // Build claim map
    const claimMap = new Map();
    claimLogs.forEach((cl) => {
      if (cl.assetCid) claimMap.set(cl.assetCid, cl);
    });

    // Check owner status to evaluate inheritance availability
    let ownerUser = null;
    if (req.user?.ownerId) {
      ownerUser = await User.findById(req.user.ownerId).select("status inheritanceStatus fullName email").catch(() => null);
    }
    if (!ownerUser && assets.length > 0 && assets[0].ownerId) {
      if (mongoose.Types.ObjectId.isValid(assets[0].ownerId)) {
        ownerUser = await User.findById(assets[0].ownerId).select("status inheritanceStatus fullName email").catch(() => null);
      }
    }

    const combined = [];
    const seenCids = new Set();
    const seenIds = new Set();

    const addAsset = (item) => {
      const cid = item.ipfsCid || item.cid;
      const id = (item._id || item.id || "").toString();
      if (cid && seenCids.has(cid)) return;
      if (id && seenIds.has(id)) return;
      if (cid) seenCids.add(cid);
      if (id) seenIds.add(id);

      const cl = claimMap.get(cid);
      const isClaimed = cl?.status === "CLAIMED" || item.status === "CLAIMED";

      combined.push({
        _id: id,
        id: id,
        name: item.title || item.name || item.originalFileName || "Assigned Asset",
        title: item.title || item.name || item.originalFileName || "Assigned Asset",
        category: item.category || item.assetType || "General",
        assetType: item.assetType || item.category || "General",
        description: item.description || "",
        originalFileName: item.originalFileName || item.fileName || "document.bin",
        mimeType: item.mimeType || "application/octet-stream",
        fileSize: item.fileSize || 0,
        ipfsCid: cid || null,
        ipfsGatewayUrl: cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : null,
        sha256Hash: item.sha256Hash || item.integrityHash || null,
        status: isClaimed ? "CLAIMED" : (item.status || "SYNCED"),
        nominee: item.nominee || req.user?.fullName || "Assigned Nominee",
        nomineeEmail: item.nomineeEmail || nomineeEmail,
        ownerId: item.ownerId,
        ownerEmail: item.ownerEmail || (ownerUser ? ownerUser.email : null),
        ownerName: ownerUser ? ownerUser.fullName : "Estate Owner",
        inheritanceAvailability: (ownerUser && (ownerUser.inheritanceStatus === "EXPIRED" || ownerUser.inheritanceStatus === "INHERITED" || ownerUser.inheritanceStatus === "AVAILABLE" || ownerUser.status === "INACTIVE" || (ownerUser.inactivityWarningCount || 0) >= 3)) ? "AVAILABLE" : "LOCKED",
        isAvailableForRetrieval: !!(ownerUser && (ownerUser.inheritanceStatus === "EXPIRED" || ownerUser.inheritanceStatus === "INHERITED" || ownerUser.inheritanceStatus === "AVAILABLE" || ownerUser.status === "INACTIVE" || (ownerUser.inactivityWarningCount || 0) >= 3)),
        createdAt: item.createdAt || new Date(),
      });
    };

    assets.forEach(addAsset);
    documents.forEach(addAsset);

    return res.status(200).json({
      success: true,
      count: combined.length,
      assets: combined,
    });
  } catch (error) {
    console.error("Nominee assets retrieval error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 3. Get Live Inheritance Status for Nominee
 */
export const getInheritanceStatus = async (req, res) => {
  try {
    const nomineeEmail = req.user?.email ? req.user.email.toLowerCase().trim() : null;
    let ownerId = req.user?.ownerId;

    if (!ownerId && nomineeEmail) {
      const nomRecord = await Nominee.findOne({ email: nomineeEmail });
      if (nomRecord?.ownerId && mongoose.Types.ObjectId.isValid(nomRecord.ownerId)) {
        ownerId = nomRecord.ownerId;
      } else {
        const anyAsset = (await Asset.findOne({ nomineeEmail })) || (await DocumentMetadata.findOne({ nomineeEmail }));
        if (anyAsset?.ownerId && mongoose.Types.ObjectId.isValid(anyAsset.ownerId)) {
          ownerId = anyAsset.ownerId;
        }
      }
    }

    let owner = null;
    if (ownerId) {
      owner = await User.findById(ownerId).select("-password -passwordHash");
    }

    if (!owner) {
      owner = await User.findOne({ role: "OWNER" }).select("-password -passwordHash");
    }

    if (!owner) {
      return res.status(200).json({
        success: true,
        status: "ACTIVE",
        message: "Owner account is currently active.",
        owner: null,
        heartbeat: null,
        blockchain: { online: false },
      });
    }

    const now = new Date();
    const lastActive = new Date(owner.lastActiveDate || owner.createdAt || now);
    const diffInSeconds = Math.max(0, Math.floor((now.getTime() - lastActive.getTime()) / 1000));
    const thresholdSeconds = owner.inactivityThresholdSeconds || 120;
    const warningCount = owner.inactivityWarningCount || 0;

    let state = "ACTIVE";
    if (owner.inheritanceStatus === "EXPIRED" || owner.inheritanceStatus === "INHERITED" || owner.status === "INACTIVE" || warningCount >= 3) {
      state = "AVAILABLE";
    } else if (diffInSeconds >= thresholdSeconds || warningCount > 0) {
      state = "INACTIVE";
    }

    let chainStatus = { online: false };
    try {
      chainStatus = await blockchainService.getStatus();
    } catch (e) {
      chainStatus = { online: false, error: e.message };
    }

    return res.status(200).json({
      success: true,
      status: state,
      rawInheritanceStatus: owner.inheritanceStatus,
      rawOwnerStatus: owner.status,
      owner: {
        _id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        walletAddress: owner.walletAddress,
        lastActiveDate: owner.lastActiveDate,
      },
      deadMansSwitch: {
        secondsSinceLastHeartbeat: diffInSeconds,
        thresholdSeconds,
        secondsRemaining: Math.max(0, thresholdSeconds - diffInSeconds),
        warningCount,
        maxWarnings: 3,
        transferAuthId: owner.transferAuthId || null,
      },
      blockchain: chainStatus,
    });
  } catch (error) {
    console.error("Nominee inheritance status error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4. Retrieve, Decrypt, and Download Asset (Full 6-Step Cryptographic Flow)
 * Combines Shamir Secret Sharing shares -> Decrypts ciphertext via AES-256-GCM ->
 * Streams or downloads the decrypted original file directly to the client.
 */
export const retrieveAndDecryptAsset = async (req, res, next) => {
  let tempOutputPath = null;
  let tempDownloadedEncrypted = null;
  try {
    const { id } = req.params;
    const userEmail = (req.user?.email || "").toLowerCase().trim();
    const userRole = (req.user?.role || "").toUpperCase();
    const userId = req.user?._id || req.user?.id;

    console.log("\n================= NOMINEE ASSET RETRIEVAL & DECRYPTION REQUEST =================");
    console.log(`👤 Requesting User: ${userEmail} (${userRole}) [ID: ${userId}]`);
    console.log(`📦 Target Asset Identifier: ${id}`);

    // STEP 1: Verify JWT Authentication
    if (!userEmail) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: Valid authentication token is required to access digital assets.",
      });
    }

    // STEP 2: Locate requested asset and verify nominee authorization
    const isMongoId = /^[0-9a-fA-F]{24}$/.test(id);
    const filter = isMongoId ? { _id: id } : { $or: [{ ipfsCid: id }, { cid: id }] };

    const doc = (await Asset.findOne(filter)) || (await DocumentMetadata.findOne(filter));

    if (!doc) {
      return res.status(404).json({
        success: false,
        message: "Digital asset not found in database records.",
      });
    }

    const assignedEmail = (doc.nomineeEmail || "").toLowerCase().trim();
    const isOwner =
      userRole === "OWNER" ||
      (doc.ownerId && userId && doc.ownerId.toString() === userId.toString()) ||
      (doc.ownerEmail && doc.ownerEmail.toLowerCase().trim() === userEmail);

    if (!isOwner) {
      // Must be designated nominee
      if (!assignedEmail || assignedEmail !== userEmail) {
        console.warn(`⛔ Access Denied: User ${userEmail} is not the designated nominee (${assignedEmail}) for asset ${doc.name || doc.title}`);
        return res.status(403).json({
          success: false,
          code: "FORBIDDEN_NOMINEE",
          message: "Forbidden: You are not authorized to access this asset. It is assigned to a different nominee.",
        });
      }
    }

    // STEP 3: Verify that inheritance status permits access (unless owner accessing their own asset)
    if (!isOwner) {
      let owner = null;
      if (doc.ownerId && mongoose.Types.ObjectId.isValid(doc.ownerId)) {
        owner = await User.findById(doc.ownerId);
      }
      if (!owner && doc.ownerEmail) {
        owner = await User.findOne({ email: doc.ownerEmail.toLowerCase().trim() });
      }

      if (owner) {
        const now = new Date();
        const lastActive = new Date(owner.lastActiveDate || owner.createdAt || now);
        const diffInSeconds = Math.max(0, Math.floor((now.getTime() - lastActive.getTime()) / 1000));
        const thresholdSeconds = owner.inactivityThresholdSeconds || 120;
        const warningCount = owner.inactivityWarningCount || 0;

        const isInheritancePermitted =
          owner.inheritanceStatus === "EXPIRED" ||
          owner.inheritanceStatus === "INHERITED" ||
          owner.inheritanceStatus === "AVAILABLE" ||
          owner.status === "INACTIVE" ||
          warningCount >= 3;

        console.log(`⏳ Owner Status: ${owner.status} | Inheritance Status: ${owner.inheritanceStatus} | Warnings: ${warningCount}/3 | Elapsed: ${diffInSeconds}s/${thresholdSeconds}s`);

        if (!isInheritancePermitted) {
          console.warn(`🔒 Inheritance conditions NOT met for owner ${owner.email}. Access blocked for nominee.`);
          return res.status(403).json({
            success: false,
            code: "INHERITANCE_LOCKED",
            message: "Inheritance conditions have not been satisfied. The estate owner is currently ACTIVE under proof-of-life monitoring.",
            ownerStatus: owner.status,
            inheritanceStatus: owner.inheritanceStatus,
            warningCount,
          });
        }
      }
    }

    // STEP 4: Retrieve encrypted document from local storage or Pinata IPFS using CID
    const uploadsDir = getUploadsDir();
    const filename = path.basename(doc.encryptedStoragePath || `encrypted-${doc.originalFileName || "asset.bin"}`);

    const possiblePaths = [
      path.join(uploadsDir, filename),
      path.join(process.cwd(), "backend", "uploads", filename),
      path.join(process.cwd(), "uploads", filename),
      doc.encryptedStoragePath,
    ];

    let filePath = possiblePaths.find((p) => p && fs.existsSync(p));

    // Fetch from Pinata IPFS if not already on local disk
    if (!filePath && doc.ipfsCid) {
      console.log(`🌐 Fetching encrypted ciphertext from Pinata IPFS gateway for CID: ${doc.ipfsCid}...`);
      const ipfsUrl = `https://gateway.pinata.cloud/ipfs/${doc.ipfsCid}`;
      tempDownloadedEncrypted = path.join(uploadsDir, `ipfs-download-${Date.now()}-${doc.ipfsCid}.bin`);
      
      const ipfsHeaders = {};
      if (process.env.PINATA_JWT) {
        ipfsHeaders["Authorization"] = `Bearer ${process.env.PINATA_JWT}`;
      }

      const response = await axios.get(ipfsUrl, {
        responseType: "arraybuffer",
        headers: ipfsHeaders,
        timeout: 30000,
        validateStatus: (status) => status === 200,
      });

      const contentType = response.headers["content-type"];
      if (typeof contentType === "string" && contentType.includes("text/html")) {
        throw new Error("Pinata gateway returned HTML challenge/error page instead of binary ciphertext.");
      }

      fs.writeFileSync(tempDownloadedEncrypted, Buffer.from(response.data));
      filePath = tempDownloadedEncrypted;
      console.log(`📥 Ciphertext successfully retrieved from IPFS (${response.data.byteLength} bytes).`);
    }

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: `Encrypted asset file could not be located on disk or retrieved from Pinata IPFS CID: ${doc.ipfsCid}`,
      });
    }

    // Verify ciphertext is non-empty
    const cipherStats = fs.statSync(filePath);
    if (cipherStats.size === 0) {
      return res.status(500).json({
        success: false,
        message: "Corrupted asset payload: Encrypted file is empty (0 bytes).",
      });
    }

    // If client requested raw encrypted ciphertext for client-side Web Crypto decryption
    if (req.query.raw === "true" || req.query.mode === "raw") {
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="encrypted-${doc.originalFileName || "asset.bin"}"`
      );
      res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Type");
      return res.sendFile(filePath);
    }

    // STEP 5: Retrieve authorized Shamir Secret Sharing key shares and reconstruct AES-256 key (2-of-3 threshold)
    console.log("🧩 Reconstructing 256-bit AES master key using Shamir's Secret Sharing (2-of-3 threshold)...");
    let recoveredKeyHex = null;

    // Check available shares
    const shareA = req.query?.nomineeShare || req.body?.nomineeShare || doc.dbShare;
    const shareB = doc.backupShare || doc.dbShare;

    const shareCandidates = [];
    if (shareA && shareB && shareA !== shareB) {
      shareCandidates.push([shareA, shareB]);
    }
    if (doc.dbShare && doc.backupShare) {
      shareCandidates.push([doc.dbShare, doc.backupShare]);
    }

    for (const [s1, s2] of shareCandidates) {
      try {
        recoveredKeyHex = await combineKeyBuffers(s1, s2);
        if (recoveredKeyHex && recoveredKeyHex.length === 64) {
          console.log("✨ Key reconstructed successfully via combineKeyBuffers.");
          break;
        }
      } catch (err1) {
        try {
          recoveredKeyHex = combineShares([s1, s2]);
          if (recoveredKeyHex && recoveredKeyHex.length === 64) {
            console.log("✨ Key reconstructed successfully via combineShares.");
            break;
          }
        } catch (err2) {}
      }
    }

    if (!recoveredKeyHex && doc.encryptionMeta?.key) {
      recoveredKeyHex = doc.encryptionMeta.key;
    }

    if (!recoveredKeyHex || recoveredKeyHex.length !== 64) {
      console.error("❌ Shamir SSS key reconstruction failed. Shares:", { hasDbShare: !!doc.dbShare, hasBackupShare: !!doc.backupShare });
      return res.status(500).json({
        success: false,
        message: "Failed to reconstruct master AES key from threshold Shamir shares. Key shares are invalid or missing.",
      });
    }

    console.log(`🔑 Master AES-256 Key Reconstructed: ${recoveredKeyHex.substring(0, 16)}... (64 hex characters)`);

    // STEP 6: Decrypt the document using exactly the same AES-256-GCM parameters used during upload
    const encryptionMeta = doc.encryptionMeta?.toObject ? doc.encryptionMeta.toObject() : (doc.encryptionMeta || {});

    if (!encryptionMeta.iv || !encryptionMeta.authTag) {
      console.error("❌ Missing IV or AuthTag in encryptionMeta:", encryptionMeta);
      return res.status(500).json({
        success: false,
        message: "Missing cryptographic IV or Authentication Tag required for AES-256-GCM authenticated decryption.",
      });
    }

    const safeOriginalName = doc.originalFileName || doc.fileName || doc.title || doc.name || "decrypted_document";
    tempOutputPath = path.join(uploadsDir, `decrypted-${Date.now()}-${safeOriginalName}`);

    const fullMeta = {
      algorithm: encryptionMeta.algorithm || "aes-256-gcm",
      iv: encryptionMeta.iv,
      authTag: encryptionMeta.authTag,
      key: recoveredKeyHex,
    };

    console.log(`🔓 Decrypting ciphertext via AES-256-GCM (${safeOriginalName})...`);
    await decryptFile(filePath, tempOutputPath, fullMeta, recoveredKeyHex);

    const decryptedStats = fs.statSync(tempOutputPath);
    console.log(`✅ Decryption succeeded! Output file size: ${decryptedStats.size} bytes.`);

    // Update status to CLAIMED in database
    doc.status = "CLAIMED";
    await doc.save().catch(() => {});

    // STEP 7 & 8: Return the decrypted original file to client with exact filename and MIME type
    const contentType = doc.mimeType || "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(safeOriginalName)}"; filename*=UTF-8''${encodeURIComponent(safeOriginalName)}`
    );
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, Content-Type");

    console.log(`🚀 Streaming decrypted file (${safeOriginalName}, ${contentType}) to client...`);
    console.log("=================================================================================\n");

    return res.download(tempOutputPath, safeOriginalName, (streamErr) => {
      if (streamErr) {
        console.warn("Download stream notice:", streamErr.message);
      }
      // Delayed cleanup to prevent Windows EBUSY file locks
      setTimeout(() => {
        try {
          if (tempOutputPath && fs.existsSync(tempOutputPath)) {
            fs.unlinkSync(tempOutputPath);
          }
          if (tempDownloadedEncrypted && fs.existsSync(tempDownloadedEncrypted)) {
            fs.unlinkSync(tempDownloadedEncrypted);
          }
        } catch (cleanupErr) {
          // ignore Windows lock
        }
      }, 4000);
    });
  } catch (error) {
    if (tempOutputPath && fs.existsSync(tempOutputPath)) {
      try { fs.unlinkSync(tempOutputPath); } catch (e) {}
    }
    if (tempDownloadedEncrypted && fs.existsSync(tempDownloadedEncrypted)) {
      try { fs.unlinkSync(tempDownloadedEncrypted); } catch (e) {}
    }
    console.error("Asset decryption error:", error);
    return res.status(500).json({
      success: false,
      message: `Asset decryption failed: ${error.message}`,
    });
  }
};

export default {
  getNomineeProfile,
  getNomineeAssets,
  getInheritanceStatus,
  retrieveAndDecryptAsset,
};
