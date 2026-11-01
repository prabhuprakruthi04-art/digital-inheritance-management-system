import { Router } from "express";

const router = Router();

// 1. Settings Update Endpoint (/api/owner/settings or /api/users/settings)
router.put("/owner/settings", async (req, res) => {
  try {
    const { heartbeatIntervalDays, gracePeriodDays, emailNotifications, blockchainVerification } = req.body;
    return res.status(200).json({
      success: true,
      message: "Owner security and heartbeat parameters successfully saved.",
      settings: {
        heartbeatIntervalDays: heartbeatIntervalDays || 30,
        gracePeriodDays: gracePeriodDays || 7,
        emailNotifications: emailNotifications !== undefined ? emailNotifications : true,
        blockchainVerification: blockchainVerification !== undefined ? blockchainVerification : true,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// 2. Heartbeat Ping Endpoint (/api/owner/heartbeat-ping or /api/users/heartbeat-ping)
router.post("/owner/heartbeat-ping", async (req, res) => {
  try {
    const { ownerId, verifiedAt } = req.body;
    console.log("Heartbeat Ping Received:", ownerId, verifiedAt);

    return res.status(200).json({
      success: true,
      message: "Heartbeat status updated successfully.",
      timestamp: verifiedAt || new Date().toISOString(),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
