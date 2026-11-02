import { Router } from "express";
import healthRoutes from "./health.js";
import documentRoutes from "./documents.js";
import inheritanceRoutes from "./inheritance.js";
import nomineeRoutes from "./nominees.js";
import nomineeSpecificRoutes from "./nomineeRoutes.js";
import keyRoutes from "./keys.js";
import blockchainRoutes from "./blockchain.js";
import authRoutes from "./auth.js";
import nomineeClaimRoutes from "./nomineeClaimRoutes.js";
import claimsRoutes from "./claims.js";
import userRoutes from "./userRoutes.js";
import biometricRoutes from "./biometrics.js";
import heartbeatRoutes from "./heartbeat.js";
import notificationRoutes from "./notifications.js";
import Asset from "../models/Asset.js";
import DocumentMetadata from "../models/DocumentMetadata.js";

const router = Router();

// Health Check
router.use("/api/health", healthRoutes);

// Authentication & User Management
router.use("/api/auth", authRoutes);
router.use("/api/users", userRoutes);

// Direct mount so /api/owner/settings resolves correctly
router.use("/api", userRoutes);

// Documents & Asset Storage
router.use("/api/documents", documentRoutes);
router.use("/api/inheritance", inheritanceRoutes);
router.use("/api/keys", keyRoutes);
router.use("/api/blockchain", blockchainRoutes);

// Nominees & Nominee-specific API
router.use("/api/nominee", nomineeSpecificRoutes);
router.use("/api/nominees", nomineeRoutes);
router.use("/api/claims", claimsRoutes);
router.use("/api/nominee/claims", claimsRoutes);
router.use("/api/nominee-claims", nomineeClaimRoutes);

// Biometrics (Dual-mounted for /api/biometrics and /api/face)
router.use("/api/biometrics", biometricRoutes);
router.use("/api/face", biometricRoutes);

// System Monitoring & Heartbeat
router.use("/api/heartbeat", heartbeatRoutes);
router.use("/api/notifications", notificationRoutes);

// GET /api/assets endpoint backed by MongoDB Atlas (Asset & DocumentMetadata collections)
router.get("/api/assets", async (req, res) => {
  try {
    const [assets, documents] = await Promise.all([
      Asset.find().sort({ createdAt: -1 }).lean().catch(() => []),
      DocumentMetadata.find().sort({ createdAt: -1 }).lean().catch(() => []),
    ]);

    const combined = [];
    const seenCids = new Set();
    const seenIds = new Set();

    const addItem = (item, isDoc = false) => {
      const cid = item.ipfsCid || item.cid || item.ipfsHash;
      const id = (item._id || item.id || "").toString();
      if (cid && seenCids.has(cid)) return;
      if (id && seenIds.has(id)) return;
      if (cid) seenCids.add(cid);
      if (id) seenIds.add(id);

      // Normalize category
      let category = item.category || item.assetType || (isDoc ? "General" : "General");
      const lower = category.toLowerCase();
      if (lower.includes("legal") || lower.includes("will") || lower.includes("deed")) {
        category = "Legal";
      } else if (lower.includes("media") || lower.includes("video") || lower.includes("photo")) {
        category = "Media";
      } else if (lower.includes("financial") || lower.includes("bank")) {
        category = "Financial";
      }

      combined.push({
        _id: id,
        id: id,
        title: item.title || item.name || item.originalFileName || "Asset Record",
        name: item.name || item.title || item.originalFileName || "Asset Record",
        category,
        assetType: category,
        nominee: item.nominee || item.nomineeEmail || "Assigned Nominee",
        nomineeEmail: item.nomineeEmail || null,
        description: item.description || "",
        security: item.security || "2-of-3 SSS Shares (AES-256-GCM)",
        fileName: item.fileName || item.originalFileName || item.name || "asset.bin",
        originalFileName: item.originalFileName || item.fileName || item.name || "asset.bin",
        mimeType: item.mimeType || "application/octet-stream",
        fileSize: item.fileSize || 0,
        ipfsCid: cid || null,
        cid: cid || null,
        ipfsGatewayUrl: cid ? `https://gateway.pinata.cloud/ipfs/${cid}` : null,
        status: item.status || "SYNCED",
        createdAt: item.createdAt || new Date(),
      });
    };

    assets.forEach((a) => addItem(a, false));
    documents.forEach((d) => addItem(d, true));

    return res.status(200).json(combined);
  } catch (err) {
    console.error("Could not query Asset/Document collection:", err.message);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/assets/:id
router.delete("/api/assets/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const isMongoId = /^[0-9a-fA-F]{24}$/.test(id);
    const deleteFilter = isMongoId ? { _id: id } : { $or: [{ ipfsCid: id }, { cid: id }] };

    await Promise.all([
      Asset.deleteMany(deleteFilter).catch(() => {}),
      DocumentMetadata.deleteMany(deleteFilter).catch(() => {}),
    ]);

    return res.status(200).json({
      success: true,
      message: `Asset ${id} successfully removed from vault.`,
    });
  } catch (err) {
    console.error("Asset deletion error:", err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
