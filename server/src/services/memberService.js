import { isObjectId, ROLES } from "@boardly/shared";
import { Membership } from "../models/Membership.js";
import { User } from "../models/User.js";
import { AppError } from "../utils/errors.js";
import { noRealtime } from "./realtime.js";

const memberNotFound = () => AppError.notFound("Member not found.");
const ownerIsFixed = () =>
  new AppError(400, "CANNOT_MODIFY_OWNER", "The owner's role cannot be changed or removed.");

/**
 * Who is on a board, and the owner's tools to manage them: change a role, remove someone.
 * (Whether the caller may do this - owner only - is checked before these functions run.)
 */
export function createMemberService({ realtime = noRealtime } = {}) {
  /** Find one member of a board, or throw 404. A malformed id is just "not found". */
  async function findMember(boardId, userId) {
    if (!isObjectId(userId)) throw memberNotFound();
    const membership = await Membership.findOne({ boardId, userId });
    if (!membership) throw memberNotFound();
    return membership;
  }

  /** Everyone on the board with their name and role - the owner first, then in order of joining. */
  async function listMembers(boardId) {
    const memberships = await Membership.find({ boardId }).sort({ createdAt: 1 });
    const users = await User.find({ _id: { $in: memberships.map((m) => m.userId) } }).select(
      "displayName",
    );
    const nameOf = new Map(users.map((user) => [String(user._id), user.displayName]));

    const members = memberships.map((m) => ({
      userId: String(m.userId),
      displayName: nameOf.get(String(m.userId)) ?? "Unknown user",
      role: m.role,
    }));

    // Array.sort is stable, so people who joined earlier stay ahead of later ones.
    return members.sort((a, b) => Number(b.role === ROLES.OWNER) - Number(a.role === ROLES.OWNER));
  }

  /** Make a member an editor or a viewer. Takes effect immediately for anyone with the board open. */
  async function changeRole(boardId, userId, role) {
    const membership = await findMember(boardId, userId);
    if (membership.role === ROLES.OWNER) throw ownerIsFixed();

    if (membership.role !== role) {
      membership.role = role;
      await membership.save();
      realtime.memberRoleChanged(String(boardId), String(userId), role);
    }

    const user = await User.findById(userId).select("displayName");
    return { userId: String(userId), displayName: user?.displayName ?? "Unknown user", role };
  }

  /** Take someone off the board. They lose access at once and need a new invite to come back. */
  async function removeMember(boardId, userId) {
    const membership = await findMember(boardId, userId);
    if (membership.role === ROLES.OWNER) throw ownerIsFixed();

    await Membership.deleteOne({ _id: membership._id });
    realtime.memberRemoved(String(boardId), String(userId));
  }

  return { listMembers, changeRole, removeMember };
}
