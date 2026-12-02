import { Router } from "express";
import { loginSchema, registerSchema } from "@boardly/shared";
import { validate } from "../middleware/validate.js";

/** /api/auth - register, login, refresh, logout. Public except refresh/logout, which use the cookie. */
export function createAuthRouter({ controller, limiters, requireDb, requireAllowedOrigin }) {
  const router = Router();

  router.post(
    "/register",
    limiters.authIp,
    limiters.auth,
    requireDb,
    validate(registerSchema),
    controller.register,
  );
  router.post(
    "/login",
    limiters.authIp,
    limiters.auth,
    requireDb,
    validate(loginSchema),
    controller.login,
  );
  router.post("/refresh", requireAllowedOrigin, limiters.refresh, requireDb, controller.refresh);
  router.post("/logout", requireAllowedOrigin, requireDb, controller.logout);

  return router;
}
