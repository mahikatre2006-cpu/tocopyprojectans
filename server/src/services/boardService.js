import { DEFAULT_BOARD_NAME, ROLES } from "@boardly/shared";
import { Board, toPublicBoard } from "../models/Board.js";
import { Element } from "../models/Element.js";
import { Invite } from "../models/Invite.js";
import { Membership } from "../models/Membership.js";
import { AppError } from "../utils/errors.js";
import { noRealtime } from "./realtime.js";

const boardNotFound = () => AppError.notFound("Board not found.");

/**
 * Everything about creating, reading, renaming, deleting and leaving a board.
 * This file knows nothing about HTTP - the controller turns requests into these calls.
 * Permission checks (who may call what) happen earlier, in middleware/boardAccess.js.
 */
export function createBoardService({ realtime = noRealtime } = {}) {
  /** Create a board and make the creator its owner. */
  async function createBoard(userId, name) {
    const board = await Board.create({
      name: name ?? DEFAULT_BOARD_NAME,
      ownerId: userId,
    });

    try {
      await Membership.create({ boardId: board._id, userId, role: ROLES.OWNER });
    } catch (err) {
      // A board with no owner membership would be unreachable, so undo the first step.
      await Board.deleteOne({ _id: board._id });
      throw err;
    }

    return toPublicBoard(board, ROLES.OWNER);
  }

  /** Return a board to a member, and remember that they just opened it. */
  async function getBoard(boardId, membership) {
    const board = await Board.findById(boardId);

    if (!board) {
      // The board was deleted but this membership was left behind - tidy it up.
      await Membership.deleteOne({ _id: membership._id });
      throw boardNotFound();
    }

    await Membership.updateOne({ _id: membership._id }, { lastOpenedAt: new Date() });
    return toPublicBoard(board, membership.role);
  }

  /** Change a board's name (the caller has already been checked to be the owner). */
  async function renameBoard(boardId, name, role) {
    const board = await Board.findByIdAndUpdate(
      boardId,
      { name, lastActivityAt: new Date() },
      { returnDocument: "after" },
    );
    if (!board) throw boardNotFound();

    realtime.boardRenamed(boardId, board.name);
    return toPublicBoard(board, role);
  }

  /**
   * Delete a board and everything that belongs to it.
   *
   * The board document goes BEFORE the memberships. If something fails half-way, the worst case is
   * leftover memberships pointing at a board that no longer exists. Those are harmless and are
   * cleaned up the next time someone touches them (see getBoard). The other order could leave a
   * visible board that nobody can reach.
   */
  async function deleteBoard(boardId) {
    // Things that belong to the board go first.
    await Element.deleteMany({ boardId });
    await Invite.deleteMany({ boardId });
    await Board.deleteOne({ _id: boardId });
    await Membership.deleteMany({ boardId });

    realtime.boardDeleted(boardId);
  }

  /** A viewer or editor stops being a member. The owner cannot leave - they delete the board instead. */
  async function leaveBoard(membership) {
    if (membership.role === ROLES.OWNER) {
      throw new AppError(
        400,
        "OWNER_CANNOT_LEAVE",
        "The owner cannot leave a board. Delete the board instead.",
      );
    }

    await Membership.deleteOne({ _id: membership._id });
    realtime.memberLeft(String(membership.boardId), String(membership.userId));
  }

  return { createBoard, getBoard, renameBoard, deleteBoard, leaveBoard };
}
