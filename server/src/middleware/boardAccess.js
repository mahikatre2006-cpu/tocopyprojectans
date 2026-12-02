import { can, isObjectId } from "@boardly/shared";
import { Membership } from "../models/Membership.js";
import { AppError } from "../utils/errors.js";

/** Default lookup: the signed-in user's membership of a board, or null if they are not a member. */
export function findMembership(boardId, userId) {
  return Membership.findOne({ boardId, userId }).lean();
}

/**
 * Guard for every route that belongs to one board (it expects `:boardId` in the URL).
 *
 *   router.patch("/:boardId", requireBoardAccess(ACTIONS.BOARD_RENAME), ...)
 *
 * It answers three different ways, on purpose:
 *   - not a member (or a malformed id)  -> 404, so strangers cannot tell whether a board exists
 *   - a member without the permission   -> 403
 *   - allowed                           -> the membership is saved on req.membership and we continue
 *
 * Which role may do what is decided in ONE place: the permission table in @boardly/shared.
 */
export function createBoardAccess({ lookup = findMembership } = {}) {
  return function requireBoardAccess(action) {
    return async function checkBoardAccess(req, res, next) {
      const { boardId } = req.params;
      if (!isObjectId(boardId)) return next(AppError.notFound("Board not found."));

      const membership = await lookup(boardId, req.user.id);
      if (!membership) return next(AppError.notFound("Board not found."));

      if (!can(membership.role, action)) return next(AppError.forbidden());

      req.membership = membership;
      return next();
    };
  };
}
