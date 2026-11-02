import { Router } from "express";
import {
  getNomineeProfile,
  getNomineeAssets,
  getInheritanceStatus,
  retrieveAndDecryptAsset,
} from "../controllers/nomineeController.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";

const router = Router();

// Nominee Profile (Protected with JWT & RBAC)
router.get("/profile", authenticateToken, getNomineeProfile);

// Nominee Assigned Assets (Protected with JWT)
router.get("/assets", authenticateToken, getNomineeAssets);

// Live Inheritance Status for Nominee
router.get("/inheritance-status", authenticateToken, getInheritanceStatus);

// Retrieve & Decrypt Asset (Full 6-step verification, Shamir reconstruction & AES-256 decryption)
router.get("/assets/:id/retrieve", authenticateToken, retrieveAndDecryptAsset);
router.get("/assets/:id/download", authenticateToken, retrieveAndDecryptAsset);

export default router;
