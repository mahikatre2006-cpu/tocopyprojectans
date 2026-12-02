export const REFRESH_COOKIE = "boardly_rt";

// Scoped to the auth routes only, so the cookie is not sent with any other request.
const COOKIE_PATH = "/api/auth";

function baseOptions(env) {
  return { httpOnly: true, sameSite: "strict", secure: env.COOKIE_SECURE, path: COOKIE_PATH };
}

export function setRefreshCookie(res, token, env) {
  res.cookie(REFRESH_COOKIE, token, {
    ...baseOptions(env),
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res, env) {
  res.clearCookie(REFRESH_COOKIE, baseOptions(env));
}
