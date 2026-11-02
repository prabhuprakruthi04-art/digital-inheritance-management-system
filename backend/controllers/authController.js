// backend/controllers/authController.js
import User from "../models/User.js";
import Nominee from "../models/Nominee.js";
import NomineeRecord from "../models/NomineeRecord.js";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

/**
 * Register User (Owner or Nominee)
 * Enforces field validation, email uniqueness, bcrypt password hashing,
 * owner-nominee relationship via ObjectIds, and MongoDB Atlas persistence.
 */
export async function register(req, res) {
  try {
    const { fullName, name, email, phone, password, role, ownerId, walletAddress } = req.body;

    const resolvedFullName = (fullName || name || "").trim();
    const cleanEmail = (email || "").toLowerCase().trim();
    const cleanPhone = (phone || "").trim();
    const requestedRole = (role || "OWNER").toUpperCase().trim();

    console.log(`\n================= AUTH REGISTRATION REQUEST =================`);
    console.log(`👤 Name: ${resolvedFullName}`);
    console.log(`📧 Email: ${cleanEmail}`);
    console.log(`📱 Phone: ${cleanPhone || "Not provided"}`);
    console.log(`🏷️ Role: ${requestedRole}`);

    // 1. Validate required fields
    if (!resolvedFullName) {
      console.warn("⚠️ [Auth] Validation failed: Full name is required.");
      return res.status(400).json({
        success: false,
        message: "Full name is required.",
      });
    }

    if (!cleanEmail || !cleanEmail.includes("@")) {
      console.warn("⚠️ [Auth] Validation failed: Valid email address is required.");
      return res.status(400).json({
        success: false,
        message: "A valid email address is required.",
      });
    }

    if (!password || password.length < 6) {
      console.warn("⚠️ [Auth] Validation failed: Password must be at least 6 characters.");
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters long.",
      });
    }

    if (requestedRole !== "OWNER" && requestedRole !== "NOMINEE") {
      console.warn(`⚠️ [Auth] Validation failed: Invalid role '${requestedRole}'.`);
      return res.status(400).json({
        success: false,
        message: "Role must be either OWNER or NOMINEE.",
      });
    }

    // 2. Check duplicate email in MongoDB Atlas User collection
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      console.warn(`⚠️ [Auth] Duplicate registration attempted for email: ${cleanEmail}`);
      return res.status(409).json({
        success: false,
        message: `An account is already registered with email address '${cleanEmail}'. Please sign in instead.`,
      });
    }

    // 3. Resolve Owner relationship if registering as Nominee
    let resolvedOwnerId = null;
    if (requestedRole === "NOMINEE") {
      if (ownerId && mongoose.Types.ObjectId.isValid(ownerId)) {
        resolvedOwnerId = new mongoose.Types.ObjectId(ownerId);
      } else {
        // Query if an existing owner previously assigned this nominee by email
        const assignedNominee =
          (await Nominee.findOne({ email: cleanEmail })) ||
          (await NomineeRecord.findOne({ email: cleanEmail }));

        if (assignedNominee?.ownerId) {
          if (mongoose.Types.ObjectId.isValid(assignedNominee.ownerId)) {
            resolvedOwnerId = new mongoose.Types.ObjectId(assignedNominee.ownerId);
          } else {
            // Find owner user matching ownerId string or name
            const matchingOwner =
              (await User.findOne({ _id: assignedNominee.ownerId })) ||
              (await User.findOne({ email: assignedNominee.ownerId })) ||
              (await User.findOne({ role: "OWNER" }));
            if (matchingOwner) {
              resolvedOwnerId = matchingOwner._id;
            }
          }
        }
      }
      console.log(`🔗 [Nominee Relationship] Associated Owner ID: ${resolvedOwnerId || "Unlinked / Direct Registration"}`);
    }

    // 4. Hash password with bcrypt (salt rounds = 10)
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // 5. Save the user document in MongoDB Atlas
    const newUser = new User({
      fullName: resolvedFullName,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash,
      password: passwordHash,
      role: requestedRole,
      ownerId: resolvedOwnerId,
      walletAddress: walletAddress || "",
      lastActiveDate: new Date(),
      status: "ACTIVE",
    });

    await newUser.save();
    console.log(`✅ [Auth] Successfully saved ${requestedRole} to MongoDB Atlas! User ID: ${newUser._id}`);

    // Also update/sync Nominee collection so owner nominee dashboards see the registered state
    if (requestedRole === "NOMINEE") {
      try {
        await Nominee.findOneAndUpdate(
          { email: cleanEmail },
          {
            name: resolvedFullName,
            email: cleanEmail,
            phone: cleanPhone,
            ownerId: resolvedOwnerId ? resolvedOwnerId.toString() : "owner",
            verificationStatus: "verified",
          },
          { upsert: true, new: true }
        );
      } catch (nomErr) {
        console.warn("Nominee model sync note:", nomErr.message);
      }
    }

    // 6. Generate real signed JWT
    const token = newUser.generateAuthToken();

    console.log(`🎟️ [Auth] Generated JWT for ${cleanEmail} (Role: ${requestedRole})`);
    console.log(`=============================================================\n`);

    // 7. Return registered user's ID and account information
    return res.status(201).json({
      success: true,
      message: `${requestedRole === "OWNER" ? "Owner" : "Nominee"} registration successful!`,
      token,
      user: {
        _id: newUser._id,
        id: newUser._id,
        fullName: newUser.fullName,
        name: newUser.fullName,
        email: newUser.email,
        phone: newUser.phone,
        role: newUser.role,
        ownerId: newUser.ownerId,
        walletAddress: newUser.walletAddress,
        createdAt: newUser.createdAt,
      },
    });
  } catch (error) {
    console.error("❌ [Auth Registration Error]:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to register account in database.",
    });
  }
}

/**
 * Login User (Database-based authentication)
 * Queries user by email, compares bcrypt hash, validates role, issues JWT.
 */
export async function login(req, res) {
  try {
    const { email, username, name, password, role } = req.body;
    const loginIdentifier = (email || username || name || "").toLowerCase().trim();

    console.log(`\n================= AUTH LOGIN REQUEST =================`);
    console.log(`📧 Identifier: ${loginIdentifier}`);
    console.log(`🏷️ Specified Role: ${role || "Not specified"}`);

    // 1. Validate inputs
    if (!loginIdentifier || !password) {
      console.warn("⚠️ [Auth] Login validation failed: Email and password required.");
      return res.status(400).json({
        success: false,
        message: "Email and password are required.",
      });
    }

    // 2. Query user in MongoDB Atlas by email
    const user = await User.findOne({
      $or: [
        { email: loginIdentifier },
        { fullName: loginIdentifier },
      ],
    });

    if (!user) {
      console.warn(`❌ [Auth] Login failed: User not found in MongoDB Atlas for: ${loginIdentifier}`);
      return res.status(401).json({
        success: false,
        message: "Invalid credentials. No account found with this email.",
      });
    }

    // 3. Compare candidate password against stored bcrypt hash
    const isPasswordMatch = await user.comparePassword(password);
    if (!isPasswordMatch) {
      console.warn(`❌ [Auth] Login failed: Password mismatch for: ${loginIdentifier}`);
      return res.status(401).json({
        success: false,
        message: "Invalid credentials. Please check your password.",
      });
    }

    // 4. Verify account role if specified by frontend login toggle
    if (role) {
      const targetRole = role.toUpperCase();
      const userRole = (user.role || "OWNER").toUpperCase();

      if (targetRole !== userRole) {
        console.warn(`⚠️ [Auth] Role mismatch for ${loginIdentifier}. Account is ${userRole}, but attempted login as ${targetRole}`);
        return res.status(403).json({
          success: false,
          message: `Role mismatch: This account is registered as ${userRole}. Please switch the role toggle to ${userRole}.`,
        });
      }
    }

    // 5. Update last active timestamp in MongoDB Atlas
    user.lastActiveDate = new Date();
    await user.save();

    // 6. Generate real signed JWT token
    const token = user.generateAuthToken();

    console.log(`✅ [Auth] Login successful for: ${user.email} (Role: ${user.role})`);
    console.log(`======================================================\n`);

    // 7. Return verified account information
    return res.status(200).json({
      success: true,
      message: "Login successful!",
      token,
      user: {
        _id: user._id,
        id: user._id,
        fullName: user.fullName,
        name: user.fullName,
        email: user.email,
        phone: user.phone || "",
        role: user.role,
        ownerId: user.ownerId || null,
        walletAddress: user.walletAddress || "",
        status: user.status,
        lastActiveDate: user.lastActiveDate,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    console.error("❌ [Auth Login Error]:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Authentication failed.",
    });
  }
}

/**
 * Get Current Authenticated User Profile
 */
export async function getMe(req, res) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Unauthorized. Missing token." });
    }

    const token = authHeader.split(" ")[1];
    const jwt = (await import("jsonwebtoken")).default;
    const secret = process.env.JWT_SECRET || "mysecretkey123";

    const decoded = jwt.verify(token, secret);
    let user = await User.findById(decoded.id || decoded._id)
      .select("-password -passwordHash")
      .populate("ownerId", "fullName email phone status inheritanceStatus lastActiveDate walletAddress");

    if (!user && decoded.email) {
      user = await User.findOne({ email: decoded.email.toLowerCase() })
        .select("-password -passwordHash")
        .populate("ownerId", "fullName email phone status inheritanceStatus lastActiveDate walletAddress");
    }

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    // If nominee is unlinked, attempt automatic resolution from Nominee model or Asset model
    if (user.role === "NOMINEE" && !user.ownerId) {
      try {
        const nomDoc = await Nominee.findOne({ email: user.email.toLowerCase() });
        let ownerUser = null;
        if (nomDoc?.ownerId) {
          if (mongoose.Types.ObjectId.isValid(nomDoc.ownerId)) {
            ownerUser = await User.findById(nomDoc.ownerId).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress");
          } else {
            ownerUser = await User.findOne({ email: nomDoc.ownerId }).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress");
          }
        }
        if (!ownerUser) {
          // Check assets assigned to this nominee email
          const assignedAsset = (await import("../models/Asset.js")).default;
          const foundAsset = await assignedAsset.findOne({ nomineeEmail: user.email.toLowerCase() });
          if (foundAsset?.ownerId) {
            if (mongoose.Types.ObjectId.isValid(foundAsset.ownerId)) {
              ownerUser = await User.findById(foundAsset.ownerId).select("fullName email phone status inheritanceStatus lastActiveDate walletAddress");
            }
          }
        }

        if (ownerUser) {
          await User.findByIdAndUpdate(user._id, { ownerId: ownerUser._id });
          user.ownerId = ownerUser;
        }
      } catch (linkErr) {
        console.warn("Owner auto-link notice in getMe:", linkErr.message);
      }
    }

    return res.status(200).json({ success: true, user });
  } catch (error) {
    return res.status(401).json({ success: false, message: "Invalid or expired token." });
  }
}

/**
 * Update Authenticated User Profile
 */
export async function updateProfile(req, res) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ success: false, message: "Unauthorized. Missing token." });
    }

    const token = authHeader.split(" ")[1];
    const jwt = (await import("jsonwebtoken")).default;
    const secret = process.env.JWT_SECRET || "mysecretkey123";
    const decoded = jwt.verify(token, secret);
    const userId = decoded.id || decoded._id;

    const { fullName, phone, walletAddress } = req.body;
    const updates = {};
    if (fullName !== undefined) updates.fullName = fullName.trim();
    if (phone !== undefined) updates.phone = phone.trim();
    if (walletAddress !== undefined) updates.walletAddress = walletAddress.trim();

    const updatedUser = await User.findByIdAndUpdate(userId, updates, { new: true })
      .select("-password -passwordHash")
      .populate("ownerId", "fullName email phone status inheritanceStatus lastActiveDate walletAddress");

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    // Also sync to Nominee collection if role is NOMINEE
    if (updatedUser.role === "NOMINEE") {
      await Nominee.findOneAndUpdate(
        { email: updatedUser.email },
        {
          name: updatedUser.fullName,
          phone: updatedUser.phone,
          walletAddress: updatedUser.walletAddress,
        }
      ).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully.",
      user: updatedUser,
    });
  } catch (error) {
    console.error("Profile update error:", error);
    return res.status(500).json({ success: false, message: error.message || "Failed to update profile." });
  }
}

export default {
  register,
  login,
  getMe,
  updateProfile,
};
