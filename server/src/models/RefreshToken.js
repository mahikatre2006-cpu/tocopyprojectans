import mongoose from "mongoose";

/**
 * One document per issued refresh token. Tokens are opaque 256-bit random strings; only a keyed
 * hash is stored. Tokens belong to a `family` (one login session); rotating a token creates a new
 * one in the same family, and presenting an already-rotated token (reuse) revokes the family.
 */
const refreshTokenSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    family: { type: String, required: true, index: true },
    expiresAt: { type: Date, required: true },
    rotatedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    userAgent: { type: String },
    ip: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// MongoDB removes the document once expiresAt passes.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RefreshToken =
  mongoose.models.RefreshToken ?? mongoose.model("RefreshToken", refreshTokenSchema);
