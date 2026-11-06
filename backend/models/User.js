
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, "Full name is required"],
      trim: true,
    },
    email: {
      type: String,
      required: [true, "Email address is required"],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    passwordHash: {
      type: String,
      required: false,
    },
    password: {
      type: String,
      required: false,
    },
    role: {
      type: String,
      enum: ["OWNER", "NOMINEE", "owner", "nominee", "ADMIN", "admin"],
      default: "OWNER",
      set: (val) => (val ? val.toUpperCase() : "OWNER"),
    },

    // Links a nominee to the assigned asset owner
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE", "LOCKED"],
      default: "ACTIVE",
    },
    walletAddress: {
      type: String,
      trim: true,
      default: "",
    },
    faceDescriptor: {
      type: [Number],
      default: [],
    },
    lastActiveDate: {
      type: Date,
      default: Date.now,
    },
    inactivityThresholdSeconds: {
      type: Number,
      default: 120,
    },
    inheritanceStatus: {
      type: String,
      enum: [
        "ACTIVE",
        "PENDING_VERIFICATION",
        "EXPIRED",
        "INHERITED",
        "active",
        "triggered",
        "expired",
      ],
      default: "ACTIVE",
    },
    lastTierNotified: {
      type: Number,
      default: 0,
    },
    inactivityWarningCount: {
      type: Number,
      default: 0,
      min: 0,
      max: 3,
    },
    lastWarningSentAt: {
      type: Date,
      default: null,
    },
    assignedNomineeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Nominee",
    },
    transferAuthId: {
      type: String,
      default: null,
    },

    // Biometric verification audit history
    verificationHistory: [
      {
        timestamp: {
          type: Date,
          default: Date.now,
        },
        status: {
          type: String,
          default: "Verified",
        },
        method: {
          type: String,
          default: "Biometric Face Verification",
        },
        confidenceScore: {
          type: Number,
          default: null,
        },
      },
    ],
  },
  { timestamps: true }
);

// Pre-save hook: Hash passwords with bcrypt
userSchema.pre("save", async function () {
  if (this.password && (this.isModified("password") || !this.passwordHash)) {
    if (
      !this.password.startsWith("$2a$") &&
      !this.password.startsWith("$2b$")
    ) {
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash(this.password, salt);
      this.password = hash;
      this.passwordHash = hash;
    } else {
      this.passwordHash = this.password;
    }
  } else if (this.passwordHash && !this.password) {
    this.password = this.passwordHash;
  }
});

// Verify candidate password
userSchema.methods.comparePassword = async function (candidatePassword) {
  const hash = this.passwordHash || this.password;
  if (!hash || !candidatePassword) return false;
  return bcrypt.compare(candidatePassword, hash);
};

// Generate signed JWT token
userSchema.methods.generateAuthToken = function () {
  const secret = process.env.JWT_SECRET || "mysecretkey123";
  const normalizedRole = this.role ? this.role.toUpperCase() : "OWNER";

  return jwt.sign(
    {
      id: this._id,
      _id: this._id,
      email: this.email,
      role: normalizedRole,
      fullName: this.fullName,
      ownerId: this.ownerId || null,
    },
    secret,
    { expiresIn: "7d" }
  );
};

const User = mongoose.model("User", userSchema);

export default User;
