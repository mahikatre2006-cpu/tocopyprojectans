import {
  isInviteCode,
  isObjectId,
  MAX_MEMBERS_PER_BOARD,
  normalizeInviteCode,
  roleAtLeast,
} from "@boardly/shared";
import { Board } from "../models/Board.js";
import { Invite, inviteStatus, toPublicInvite } from "../models/Invite.js";
import { Membership } from "../models/Membership.js";
import { User } from "../models/User.js";
import { AppError } from "../utils/errors.js";
import { generateInviteCode } from "../utils/inviteCode.js";
import { noRealtime } from "./realtime.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// The ways an invite can be unusable, each with its own status and message.
const invalidInvite = () => new AppError(404, "INVITE_INVALID", "This invite link is not valid.");
const INVITE_PROBLEMS = {
  revoked: () =>
    new AppError(410, "INVITE_REVOKED", "This invite link was turned off by the owner."),
  expired: () => new AppError(410, "INVITE_EXPIRED", "This invite link has expired."),
  exhausted: () =>
    new AppError(
      410,
      "INVITE_EXHAUSTED",
      "This invite link has already been used the maximum number of times.",
    ),
};

/**
 * Creating, listing and revoking invites (owner), and previewing / using one (any signed-in user).
 *
 * Who is allowed to call what is decided before these functions run:
 *   - owner-only management is guarded in routes/boards.js
 *   - preview and redeem only need a signed-in user, plus the rate limit in routes/invites.js
 */
export function createInviteService({ env, logger, realtime = noRealtime }) {
  // The shareable link. The first allowed browser origin is the app's public address.
  const linkFor = (code) => `${env.CLIENT_ORIGINS[0]}/join/${code}`;

  // --- owner: manage invites ------------------------------------------------------------------

  /** Make a new invite for a board. */
  async function createInvite(boardId, userId, { role, expiresInDays, maxUses }) {
    const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * DAY_MS) : null;

    // Codes are random, so a clash with an existing code is astronomically unlikely - but the
    // database guarantees uniqueness anyway, and if it ever objects we simply draw another code.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const invite = await Invite.create({
          boardId,
          code: generateInviteCode(),
          role,
          createdBy: userId,
          expiresAt,
          maxUses,
        });
        return toPublicInvite(invite, linkFor);
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    throw new Error("Could not generate a unique invite code.");
  }

  /** All invites of a board, newest first, each with its status (active / expired / ...). */
  async function listInvites(boardId) {
    const invites = await Invite.find({ boardId }).sort({ createdAt: -1 }).limit(200);
    return invites.map((invite) => toPublicInvite(invite, linkFor));
  }

  /** Turn an invite off. People who already joined with it keep their access. */
  async function revokeInvite(boardId, inviteId) {
    if (!isObjectId(inviteId)) throw AppError.notFound("Invite not found.");

    // Looking it up by BOTH ids means an owner can only ever revoke invites of their own board.
    const invite = await Invite.findOne({ _id: inviteId, boardId });
    if (!invite) throw AppError.notFound("Invite not found.");

    if (!invite.revokedAt) {
      invite.revokedAt = new Date();
      await invite.save();
    }
  }

  // --- anyone signed in: look at an invite, then use it ----------------------------------------

  /**
   * Find an invite by the code a person typed or pasted, and make sure it can be used.
   * Throws 404 for an unknown code and 410 for a revoked / expired / used-up one.
   * Failed attempts are logged (without the code) so guessing shows up in the logs.
   */
  async function loadUsableInvite(userId, rawCode) {
    const code = normalizeInviteCode(rawCode);
    const invite = isInviteCode(code) ? await Invite.findOne({ code }) : null;

    if (!invite) {
      logger.warn({ event: "invite.unknown_code", userId }, "unknown invite code");
      throw invalidInvite();
    }

    const status = inviteStatus(invite);
    if (status !== "active") {
      logger.info({ event: "invite.unusable", userId, status }, "unusable invite code");
      throw INVITE_PROBLEMS[status]();
    }
    return invite;
  }

  /**
   * What the "Join board?" page shows. Returns only the board's name, the owner's name and the
   * role on offer - never any content of the board.
   */
  async function previewInvite(userId, rawCode) {
    const invite = await loadUsableInvite(userId, rawCode);

    const board = await Board.findById(invite.boardId);
    if (!board) throw invalidInvite();

    const [owner, membership] = await Promise.all([
      User.findById(board.ownerId).select("displayName"),
      Membership.findOne({ boardId: board._id, userId }),
    ]);

    return {
      boardName: board.name,
      ownerName: owner?.displayName ?? "Someone",
      role: invite.role,
      // If the person is already in, the page can say so (and link to the board).
      alreadyMember: Boolean(membership),
      currentRole: membership?.role ?? null,
      boardId: membership ? String(board._id) : null,
    };
  }

  /**
   * Use an invite. Returns { boardId, role }.
   *
   *   - new person            -> becomes a member with the invite's role (uses up one use)
   *   - already a member      -> keeps the higher of the two roles; only an upgrade uses up a use
   *   - the owner             -> nothing changes
   */
  async function redeemInvite(userId, rawCode) {
    const invite = await loadUsableInvite(userId, rawCode);

    const board = await Board.findById(invite.boardId);
    if (!board) throw invalidInvite();

    const existing = await Membership.findOne({ boardId: board._id, userId });
    if (existing) return keepOrUpgrade(existing, invite);

    return joinAsNewMember(board, userId, invite);
  }

  /** An existing member opened another invite: upgrade them if it offers more, never downgrade. */
  async function keepOrUpgrade(membership, invite) {
    const offersMore = invite.role !== membership.role && roleAtLeast(invite.role, membership.role);

    if (!offersMore) return { boardId: String(membership.boardId), role: membership.role };

    await useUpOneUse(invite);
    await Membership.updateOne(
      { _id: membership._id },
      { role: invite.role, joinedVia: invite._id },
    );
    realtime.memberRoleChanged(String(membership.boardId), String(membership.userId), invite.role);
    return { boardId: String(membership.boardId), role: invite.role };
  }

  async function joinAsNewMember(board, userId, invite) {
    // A soft cap on board size. (Two people joining at the very same moment could overshoot by one,
    // which is harmless for a cap of this size.)
    const memberCount = await Membership.countDocuments({ boardId: board._id });
    if (memberCount >= MAX_MEMBERS_PER_BOARD) {
      throw new AppError(
        422,
        "BOARD_FULL",
        "This board has reached its maximum number of members.",
      );
    }

    await useUpOneUse(invite);

    try {
      await Membership.create({
        boardId: board._id,
        userId,
        role: invite.role,
        joinedVia: invite._id,
      });
    } catch (err) {
      await giveBackOneUse(invite); // they did not actually join, so do not charge the invite

      if (err?.code === 11000) {
        // The same person joined in another request a moment ago: that is fine, they are in.
        const membership = await Membership.findOne({ boardId: board._id, userId });
        return { boardId: String(board._id), role: membership.role };
      }
      throw err;
    }

    return { boardId: String(board._id), role: invite.role };
  }

  /**
   * Use up one use of an invite - in ONE atomic database step.
   *
   * The update only happens if the invite is STILL usable at that exact moment (not revoked, not
   * expired, uses left). So if two people race for the last use, the database lets exactly one
   * through; the other gets a clear "used up" error. Checking first and updating afterwards would
   * let both in.
   */
  async function useUpOneUse(invite) {
    const now = new Date();
    const result = await Invite.updateOne(
      {
        _id: invite._id,
        revokedAt: null,
        $and: [
          { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
          { $or: [{ maxUses: null }, { $expr: { $lt: ["$useCount", "$maxUses"] } }] },
        ],
      },
      { $inc: { useCount: 1 } },
    );

    if (result.modifiedCount === 0) {
      // Someone else got there first (or the owner just revoked it). Say why.
      const latest = await Invite.findById(invite._id);
      const status = latest ? inviteStatus(latest) : "revoked";
      throw (INVITE_PROBLEMS[status] ?? invalidInvite)();
    }
  }

  async function giveBackOneUse(invite) {
    await Invite.updateOne({ _id: invite._id }, { $inc: { useCount: -1 } });
  }

  return { createInvite, listInvites, revokeInvite, previewInvite, redeemInvite };
}
