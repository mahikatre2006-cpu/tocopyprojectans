import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true, // unique index; the DB is the final arbiter of duplicate emails
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    // bcrypt hash. Never selected by default and never serialised.
    passwordHash: { type: String, required: true, select: false },
    // Length rules (2-40 code points) are enforced by the shared Zod schema; this limit is only a
    // generous safety net because Mongoose counts UTF-16 units, not code points.
    displayName: { type: String, required: true, trim: true, maxlength: 200 },
  },
  { timestamps: true },
);

export const User = mongoose.models.User ?? mongoose.model("User", userSchema);

/** The only user shape that ever leaves the server. */
export function toPublicUser(user) {
  return {
    id: String(user._id),
    email: user.email,
    displayName: user.displayName,
    createdAt: user.createdAt,
  };
}
