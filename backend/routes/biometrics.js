
import { Router } from "express";
import User from "../models/User.js";

const router = Router();

const THRESHOLD = 0.6;

const isValidDescriptor = (descriptor) =>
  Array.isArray(descriptor) &&
  descriptor.length === 128 &&
  descriptor.every(
    (value) => typeof value === "number" && Number.isFinite(value)
  );

const calculateDistance = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return Infinity;
  }

  return Math.sqrt(
    a.reduce((sum, value, index) => {
      return sum + Math.pow(value - b[index], 2);
    }, 0)
  );
};

// Calculate face similarity score from distance
const calculateConfidence = (distance) => {
  if (!Number.isFinite(distance)) return 0;

  return Math.max(
    0,
    Math.min(100, (1 - distance / THRESHOLD) * 100)
  );
};

// POST /api/biometrics/enroll-face
router.post("/enroll-face", async (req, res) => {
  try {
    const { ownerId, faceDescriptor } = req.body;

    if (!ownerId || !isValidDescriptor(faceDescriptor)) {
      return res.status(400).json({
        success: false,
        message: "A valid owner ID and 128-value face descriptor are required.",
      });
    }

    const user = await User.findById(ownerId);

    if (!user || !["OWNER"].includes(String(user.role).toUpperCase())) {
      return res.status(404).json({
        success: false,
        message: "Owner account not found.",
      });
    }

    // Save the descriptor only in this owner's MongoDB record.
    user.faceDescriptor = faceDescriptor;
    user.status = "ACTIVE";
    user.lastActiveDate = new Date();

    user.verificationHistory.unshift({
      timestamp: new Date(),
      status: "Enrolled",
      method: "Face Biometrics Enrollment",
      confidenceScore: null,
    });

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Face profile registered successfully!",
    });
  } catch (error) {
    console.error("Face enrollment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to enroll face profile.",
    });
  }
});

// POST /api/biometrics/verify-face
router.post("/verify-face", async (req, res) => {
  try {
    const { ownerId, faceDescriptor } = req.body;

    if (!ownerId || !isValidDescriptor(faceDescriptor)) {
      return res.status(400).json({
        success: false,
        message: "A valid owner ID and 128-value face descriptor are required.",
      });
    }

    const user = await User.findById(ownerId);

    if (!user || !["OWNER"].includes(String(user.role).toUpperCase())) {
      return res.status(404).json({
        success: false,
        message: "Owner account not found.",
      });
    }

    if (!isValidDescriptor(user.faceDescriptor)) {
      return res.status(404).json({
        success: false,
        message: "No valid face profile found. Please enroll first.",
      });
    }

    // Compare enrolled and captured face descriptors
    const distance = calculateDistance(
      user.faceDescriptor,
      faceDescriptor
    );

    // Calculate similarity score
    const confidenceScore = calculateConfidence(distance);

    // Reject if distance exceeds the matching threshold
    if (distance > THRESHOLD) {
      return res.status(401).json({
        success: false,
        match: false,
        message: "Face verification failed. Facial features do not match.",
      });
    }

    const now = new Date();

    user.lastActiveDate = now;
    user.status = "ACTIVE";
    user.inheritanceStatus = "ACTIVE";
    user.inactivityWarningCount = 0;
    user.lastTierNotified = 0;

    // Save verification record with confidence score
    user.verificationHistory.unshift({
      timestamp: now,
      status: "Verified",
      method: "Face Biometrics",
      confidenceScore: Number(confidenceScore.toFixed(2)),
    });

    await user.save();

    return res.status(200).json({
      success: true,
      match: true,
      message: "Identity verified! Heartbeat timer reset successfully.",
      lastActiveDate: user.lastActiveDate,
      confidenceScore: Number(confidenceScore.toFixed(2)),
    });
  } catch (error) {
    console.error("Face verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error during face verification.",
    });
  }
});

// GET /api/biometrics/history?ownerId=...
router.get("/history", async (req, res) => {
  try {
    const { ownerId } = req.query;

    if (!ownerId) {
      return res.status(400).json({
        success: false,
        message: "Missing ownerId parameter.",
      });
    }

    const user = await User.findById(ownerId).select(
      "status lastActiveDate verificationHistory"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        status: user.status || "ACTIVE",
        lastActiveDate: user.lastActiveDate,
        history: (user.verificationHistory || []).map((record) => ({
          verifiedAt: record.timestamp,
          method: record.method,
          status: record.status,
          confidenceScore:
            record.confidenceScore != null
              ? `${record.confidenceScore.toFixed(2)}%`
              : null,
        })),
      },
    });
  } catch (error) {
    console.error("Fetch biometric history error:", error);

    return res.status(500).json({
      success: false,
      message: "Could not fetch verification history.",
    });
  }
});

export default router;
