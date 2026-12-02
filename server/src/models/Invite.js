import mongoose from "mongoose";
import { INVITE_ROLES } from "@boardly/shared";

// An invite is a secret code that lets whoever holds it join a board with a fixed role.
// Redeeming it creates a Membership; the invite itself stays around so the owner can see how often
// it was used and revoke it.
const inviteSchema = new mongoose.Schema(
  {
    boardId: { type: mongoose.Schema.Types.ObjectId, ref: "Board", required: true, index: true },

    // The secret, e.g. "K7Q2M9XPA4". Unique across all boards.
    code: { type: String, required: true, unique: true },

    // The role the person gets. Never "owner".
    role: { type: String, enum: INVITE_ROLES, required: true },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    // null means "never expires".
    expiresAt: { type: Date, default: null },

    // null means "unlimited uses".
    maxUses: { type: Number, default: null },
    useCount: { type: Number, default: 0 },

    // Set when the owner revokes the invite. People who already joined keep their access.
    revokedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const Invite = mongoose.models.Invite ?? mongoose.model("Invite", inviteSchema);

/**
 * Can this invite still be used? One of:
 *   "revoked"    the owner switched it off
 *   "expired"    its expiry time has passed
 *   "exhausted"  it has been used as many times as allowed
 *   "active"     usable
 * This is the single place that decides it.
 */
export function inviteStatus(invite, now = new Date()) {
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt && invite.expiresAt <= now) return "expired";
  if (invite.maxUses != null && invite.useCount >= invite.maxUses) return "exhausted";
  return "active";
}

/** The invite as shown to the board's owner. `linkFor(code)` builds the shareable URL. */
export function toPublicInvite(invite, linkFor) {
  return {
    id: String(invite._id),
    code: invite.code,
    link: linkFor(invite.code),
    role: invite.role,
    status: inviteStatus(invite),
    expiresAt: invite.expiresAt,
    maxUses: invite.maxUses,
    useCount: invite.useCount,
    createdAt: invite.createdAt,
  };
}
