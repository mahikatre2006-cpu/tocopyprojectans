import mongoose from "mongoose";
import { ROLE_LIST } from "@boardly/shared";

// One document per (board, user) pair: "this user may open this board with this role".
// The board's creator gets role "owner"; invited people get "editor" or "viewer" (added in M3).
const membershipSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, ref: "Board", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, enum: ROLE_LIST, required: true },

    // Which invite brought this user in (empty for the owner). Filled in by M3.
    joinedVia: { type: mongoose.Schema.Types.ObjectId, ref: "Invite", default: null },

    // Last time the user opened the board; the dashboard sorts by this.
    lastOpenedAt: { type: Date, default: Date.now },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A user can have only one membership per board; the database enforces it.
membershipSchema.index({ boardId: 1, userId: 1 }, { unique: true });
// Fast "boards I belong to, most recently opened first" for the dashboard.
membershipSchema.index({ userId: 1, lastOpenedAt: -1 });

export const Membership =
  mongoose.models.Membership ?? mongoose.model("Membership", membershipSchema);
