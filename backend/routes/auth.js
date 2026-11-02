import { Router } from "express";
import { register, login, getMe, updateProfile } from "../controllers/authController.js";
import { authenticateToken } from "../middleware/auth.js";

const router = Router();

// POST /api/auth/register
router.post("/register", register);

// POST /api/auth/login
router.post("/login", login);

// GET /api/auth/me
router.get("/me", getMe);

// PUT /api/auth/profile
router.put("/profile", authenticateToken, updateProfile);

export default router;
