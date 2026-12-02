import { Router } from "express";
import { joinByCodeSchema } from "@boardly/shared";
import { validate } from "../middleware/validate.js";

/**
 * Using an invite - any signed-in user can do this (mounted at /api):
 *
 *   GET  /invites/:code        preview: which board, who owns it, which role is on offer
 *   POST /invites/:code/join   join the board through an invite link
 *   POST /join                 join the board by typing a room code ({ "code": "K7Q2M-9XPA4" })
 *
 * Each route is signed-in only, needs the database, and is rate limited per user (20 tries per
 * 10 minutes) so nobody can brute-force codes.
 */
export function createInvitesRouter({ controller, authenticate, requireDb, limiters }) {
  const router = Router();

  // The same three checks, in order, before every handler below.
  const guard = [authenticate, requireDb, limiters.join];

  router.get("/invites/:code", guard, controller.preview);
  router.post("/invites/:code/join", guard, controller.joinFromLink);
  router.post("/join", guard, validate(joinByCodeSchema), controller.joinFromCode);

  return router;
}
