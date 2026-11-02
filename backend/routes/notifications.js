import { Router } from "express";
import Notification from "../models/Notification.js";
import { optionalAuth, authenticateToken } from "../middleware/auth.js";

const router = Router();

// GET /api/notifications
router.get("/", optionalAuth, async (req, res) => {
  try {
    const userId = req.query.userId || req.query.ownerId || req.user?._id;
    const userRole = (req.user?.role || req.query.role || "OWNER").toUpperCase();
    const ownerId = req.user?.ownerId || req.query.ownerId;

    let queryFilter = {};

    if (userId) {
      if (userRole === "NOMINEE") {
        queryFilter = {
          $or: [
            { userId },
            { recipientModel: "Nominee" },
            ...(ownerId ? [{ ownerId, recipientModel: "Nominee" }] : []),
          ],
        };
      } else {
        queryFilter = {
          $or: [
            { userId },
            { ownerId: userId },
          ],
        };
      }
    } else {
      // General fallback if unauthenticated
      queryFilter = {};
    }

    const notifications = await Notification.find(queryFilter)
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    return res.status(200).json({
      success: true,
      count: notifications.length,
      notifications,
      data: notifications,
    });
  } catch (error) {
    console.error("Notifications fetch error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/notifications/unread-count
router.get("/unread-count", optionalAuth, async (req, res) => {
  try {
    const userId = req.user?._id || req.query.userId || req.query.ownerId;
    const userRole = (req.user?.role || req.query.role || "OWNER").toUpperCase();

    let queryFilter = { read: false };
    if (userId) {
      if (userRole === "NOMINEE") {
        queryFilter = {
          read: false,
          $or: [{ userId }, { recipientModel: "Nominee" }],
        };
      } else {
        queryFilter = {
          read: false,
          $or: [{ userId }, { ownerId: userId }],
        };
      }
    }

    const count = await Notification.countDocuments(queryFilter);
    return res.status(200).json({ success: true, count, unreadCount: count });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PATCH /api/notifications/:id/read
router.patch("/:id/read", async (req, res) => {
  try {
    const { id } = req.params;
    const updated = await Notification.findByIdAndUpdate(
      id,
      { read: true },
      { new: true }
    );
    return res.status(200).json({ success: true, notification: updated });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PATCH or PUT /api/notifications/read-all
const handleReadAll = async (req, res) => {
  try {
    const userId = req.body.userId || req.body.ownerId || req.user?._id;
    const filter = userId
      ? { $or: [{ userId }, { ownerId: userId }], read: false }
      : { read: false };

    await Notification.updateMany(filter, { read: true });

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

router.patch("/read-all", optionalAuth, handleReadAll);
router.put("/read-all", optionalAuth, handleReadAll);

// DELETE /api/notifications/:id
router.delete("/:id", async (req, res) => {
  try {
    await Notification.findByIdAndDelete(req.params.id);
    return res.status(200).json({ success: true, message: "Notification deleted." });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/notifications (Create notification or test alert)
router.post("/", optionalAuth, async (req, res) => {
  try {
    const { title, message, type, recipientModel, userId, ownerId } = req.body;
    const newNotification = await Notification.create({
      title: title || "System Alert",
      message: message || "New system notification received.",
      type: type || "info",
      recipientModel: recipientModel || "User",
      userId: userId || req.user?._id || ownerId,
      ownerId: ownerId || req.user?.ownerId || userId,
      read: false,
    });

    return res.status(201).json({
      success: true,
      notification: newNotification,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
