import { Router } from "express";
import {
  ACTIONS,
  changeRoleSchema,
  createBoardSchema,
  createInviteSchema,
  listBoardsQuerySchema,
  renameBoardSchema,
} from "@boardly/shared";
import { validate } from "../middleware/validate.js";

/**
 * /api/boards
 *
 *   The board itself
 *   GET    /                                the dashboard list: boards you own or joined (paged)
 *   POST   /                                create a board (you become its owner)
 *   GET    /:boardId                        open a board you belong to
 *   PATCH  /:boardId                        rename (owner only)
 *   DELETE /:boardId                        delete (owner only)
 *   POST   /:boardId/leave                  stop being a member (editor/viewer)
 *
 *   Its members
 *   GET    /:boardId/members                who is on the board (any member)
 *   PATCH  /:boardId/members/:userId        change someone's role (owner only)
 *   DELETE /:boardId/members/:userId        remove someone (owner only)
 *
 *   Its invites (owner only) - using an invite lives in routes/invites.js
 *   POST   /:boardId/invites                create an invite link / room code
 *   GET    /:boardId/invites                list invites with their status
 *   DELETE /:boardId/invites/:inviteId      revoke an invite
 *
 * Every route needs a signed-in user and a working database. Routes with :boardId also run
 * requireBoardAccess, which checks membership and permission before the handler is reached.
 */
export function createBoardsRouter({
  controller,
  memberController,
  inviteController,
  authenticate,
  requireDb,
  limiters,
  requireBoardAccess,
}) {
  const router = Router();

  router.use(authenticate, requireDb);

  // --- the board itself
  router.get("/", validate(listBoardsQuerySchema, "query"), controller.list);
  router.post("/", limiters.boardCreate, validate(createBoardSchema), controller.create);
  router.get("/:boardId", requireBoardAccess(ACTIONS.BOARD_VIEW), controller.get);
  router.patch(
    "/:boardId",
    requireBoardAccess(ACTIONS.BOARD_RENAME),
    validate(renameBoardSchema),
    controller.rename,
  );
  router.delete("/:boardId", requireBoardAccess(ACTIONS.BOARD_DELETE), controller.remove);

  // Any member may call this; the service then refuses the owner with a clear message.
  router.post("/:boardId/leave", requireBoardAccess(ACTIONS.BOARD_VIEW), controller.leave);

  // --- its members
  router.get("/:boardId/members", requireBoardAccess(ACTIONS.BOARD_VIEW), memberController.list);
  router.patch(
    "/:boardId/members/:userId",
    requireBoardAccess(ACTIONS.MEMBER_MANAGE),
    validate(changeRoleSchema),
    memberController.changeRole,
  );
  router.delete(
    "/:boardId/members/:userId",
    requireBoardAccess(ACTIONS.MEMBER_MANAGE),
    memberController.remove,
  );

  // --- its invites (owner only)
  router.post(
    "/:boardId/invites",
    requireBoardAccess(ACTIONS.BOARD_SHARE),
    validate(createInviteSchema),
    inviteController.create,
  );
  router.get("/:boardId/invites", requireBoardAccess(ACTIONS.BOARD_SHARE), inviteController.list);
  router.delete(
    "/:boardId/invites/:inviteId",
    requireBoardAccess(ACTIONS.BOARD_SHARE),
    inviteController.revoke,
  );

  return router;
}
