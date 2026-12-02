import { Router } from "express";
import { profileUpdateSchema } from "@boardly/shared";
import { validate } from "../middleware/validate.js";

/** /api/users - the signed-in user's own profile. Every route requires a valid access token. */
export function createUsersRouter({ controller, authenticate, requireDb }) {
  const router = Router();

  router.use(authenticate, requireDb);
  router.get("/me", controller.me);
  router.patch("/me", validate(profileUpdateSchema), controller.updateMe);

  return router;
}
