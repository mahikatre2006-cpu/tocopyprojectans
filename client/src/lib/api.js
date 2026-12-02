import { API_URL } from "./config.js";

// The access token lives in memory only (never localStorage) - PRD M1-03. A page reload loses it
// and the app re-obtains one through the httpOnly refresh cookie (see authStore.bootstrap).
let accessToken = null;
const authLostListeners = new Set();

export const setAccessToken = (token) => {
  accessToken = token ?? null;
};
export const getAccessToken = () => accessToken;

/** Subscribe to "the session could not be recovered" (refresh failed mid-use). Returns unsubscribe. */
export function onAuthLost(listener) {
  authLostListeners.add(listener);
  return () => authLostListeners.delete(listener);
}
const notifyAuthLost = () => authLostListeners.forEach((fn) => fn());

export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** { fieldName: message } for server-side validation details. */
  get fieldErrors() {
    return Object.fromEntries(this.details.filter((d) => d.path).map((d) => [d.path, d.message]));
  }
}

async function readBody(res) {
  if (res.status === 204) return null;
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/**
 * JSON request helper. Sends the bearer token and the refresh cookie; if the server says the access
 * token is missing/expired it refreshes the session once and retries the request once.
 * `auth: false` skips both the header and the retry (login, register, refresh, logout).
 */
export async function api(
  path,
  { method = "GET", body, auth = true } = {},
  alreadyRetried = false,
) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Cannot reach the server. Check your connection and try again.",
    );
  }

  const data = await readBody(res);
  if (res.ok) return data;

  const error = new ApiError(
    res.status,
    data?.error?.code ?? "HTTP_ERROR",
    data?.error?.message ?? `Request failed (${res.status}).`,
    data?.error?.details ?? [],
  );

  const sessionProblem = error.code === "TOKEN_EXPIRED" || error.code === "UNAUTHENTICATED";
  if (auth && !alreadyRetried && res.status === 401 && sessionProblem) {
    try {
      await refreshSession();
    } catch (refreshError) {
      // Only a real "your session is over" (401) signs the person out. A server that is down or
      // out of reach must not: the session is fine and works again once the server is back.
      if (refreshError instanceof ApiError && refreshError.status === 401) notifyAuthLost();
      throw error;
    }
    return api(path, { method, body, auth }, true);
  }
  throw error;
}

let inflightRefresh = null;

/**
 * Obtain a new access token from the refresh cookie. Single-flight: concurrent callers (several
 * requests expiring together, or React StrictMode's double effect) share ONE network call, so the
 * rotating refresh token is never presented twice by this tab.
 */
export function refreshSession() {
  inflightRefresh ??= (async () => {
    try {
      const data = await api("/auth/refresh", { method: "POST", auth: false });
      setAccessToken(data.accessToken);
      return data;
    } catch (err) {
      setAccessToken(null);
      throw err;
    }
  })().finally(() => {
    inflightRefresh = null;
  });
  return inflightRefresh;
}
