import mongoose from "mongoose";

const documentMetadataSchema = new mongoose.Schema(
  {
    ownerId: { type: String, required: true, index: true },
    ownerEmail: { type: String, trim: true, lowercase: true },
    nomineeId: { type: mongoose.Schema.Types.ObjectId, ref: "Nominee" },
    nomineeEmail: { type: String, trim: true, lowercase: true, index: true },
    nominee: { type: String, trim: true },
    description: { type: String, trim: true, default: "" },
    name: { type: String, required: true, trim: true },
    title: { type: String, trim: true },
    category: { type: String, required: true, trim: true },
    assetType: { type: String, trim: true },
    originalFileName: { type: String },
    mimeType: { type: String },
    fileSize: { type: Number },
    /** AES-256 encrypted file stored locally or as blob reference */
    encryptedStoragePath: { type: String },
    /** IV + auth tag metadata for decryption (not the key) */
    encryptionMeta: {
      iv: String,
      authTag: String,
      algorithm: { type: String, default: "aes-256-gcm" },
    },
    /** Shamir's Secret Sharing (2-of-3) key shares */
    dbShare: { type: String, required: true },      // Share 2 (stored in database)
    backupShare: { type: String, required: true },  // Share 3 (stored as backup/recovery)
    ipfsCid: { type: String, index: true },
    ipfsGatewayUrl: { type: String },
    status: {
      type: String,
      enum: ["pending", "encrypting", "uploading", "synced", "failed", "CLAIMED", "SYNCED", "ENCRYPTED", "PENDING"],
      default: "synced",
    },
    blockchainTxHash: { type: String, index: true },
    integrityHash: { type: String },
    sha256Hash: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model("DocumentMetadata", documentMetadataSchema);
