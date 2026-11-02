import jwt from "jsonwebtoken";
import User from "../models/User.js";

const JWT_SECRET = process.env.JWT_SECRET || "mysecretkey123";

/**
 * Middleware: Authenticate Bearer JWT or Query Token
 * Populates req.user with decoded payload and current user record from MongoDB Atlas.
 */
export async function authenticateToken(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    } else if (req.query.token) {
      token = req.query.token;
    } else if (req.query.auth) {
      token = req.query.auth;
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. Authentication token required.",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch (jwtErr) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token. Please sign in again.",
      });
    }

    const userId = decoded.id || decoded._id;
    let user = null;
    if (userId) {
      user = await User.findById(userId).select("-password -passwordHash");
    }

    if (!user && decoded.email) {
      user = await User.findOne({ email: decoded.email.toLowerCase() }).select("-password -passwordHash");
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User account associated with this token no longer exists.",
      });
    }

    // Attach user to request
    req.user = user;
    req.userId = user._id;
    req.userRole = (user.role || decoded.role || "OWNER").toUpperCase();

    next();
  } catch (error) {
    console.error("Authentication middleware error:", error);
    return res.status(500).json({
      success: false,
      message: "Authentication validation error.",
    });
  }
}

/**
 * Middleware: Role-Based Access Control (RBAC)
 * Ensures req.user has one of the allowed roles (case-insensitive)
 */
export function requireRole(...allowedRoles) {
  const normalized = allowedRoles.map((r) => r.toUpperCase());
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required before role verification.",
      });
    }

    const currentRole = (req.user.role || req.userRole || "").toUpperCase();
    if (!normalized.includes(currentRole)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden. Role '${currentRole}' is not authorized to access this resource.`,
      });
    }

    next();
  };
}

/**
 * Middleware: Optional Authentication
 * Attaches user if valid token present, but does not block if absent
 */
export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    let token = null;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    } else if (req.query.token) {
      token = req.query.token;
    }

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const userId = decoded.id || decoded._id;
        if (userId) {
          const user = await User.findById(userId).select("-password -passwordHash");
          if (user) {
            req.user = user;
            req.userId = user._id;
            req.userRole = (user.role || "OWNER").toUpperCase();
          }
        }
      } catch {
        // Token invalid, proceed as guest
      }
    }
    next();
  } catch {
    next();
  }
}

export default {
  authenticateToken,
  requireRole,
  optionalAuth,
};
