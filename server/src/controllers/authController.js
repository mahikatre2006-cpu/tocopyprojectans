import { AppError } from "../utils/errors.js";
import { clearRefreshCookie, REFRESH_COOKIE, setRefreshCookie } from "../utils/cookies.js";

/** Thin HTTP layer: parse -> call service -> respond. Express 5 forwards async errors itself. */
export function createAuthController({ authService, env }) {
  const ctxOf = (req) => ({ ip: req.ip, userAgent: req.get("user-agent") });

  function sendSession(res, status, { user, accessToken, refreshToken }) {
    if (refreshToken) setRefreshCookie(res, refreshToken, env);
    return res.status(status).json({ user, accessToken });
  }

  return {
    async register(req, res) {
      sendSession(res, 201, await authService.register(req.valid.body, ctxOf(req)));
    },

    async login(req, res) {
      sendSession(res, 200, await authService.login(req.valid.body, ctxOf(req)));
    },

    async refresh(req, res) {
      try {
        sendSession(res, 200, await authService.refresh(req.cookies?.[REFRESH_COOKIE], ctxOf(req)));
      } catch (err) {
        // A dead refresh token is useless; drop the cookie so the browser stops sending it.
        if (err instanceof AppError && err.status === 401) clearRefreshCookie(res, env);
        throw err;
      }
    },

    async logout(req, res) {
      await authService.logout(req.cookies?.[REFRESH_COOKIE]);
      clearRefreshCookie(res, env);
      res.status(204).end();
    },

    async me(req, res) {
      res.json({ user: await authService.getUser(req.user.id) });
    },

    async updateMe(req, res) {
      sendSession(
        res,
        200,
        await authService.updateProfile(req.user.id, req.valid.body, ctxOf(req)),
      );
    },
  };
}
