import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  ApiError,
  getAccessToken,
  onAuthLost,
  refreshSession,
  setAccessToken,
} from "../src/lib/api.js";

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const err = (status, code, message = code, details = []) =>
  json(status, { error: { code, message, details } });

let fetchMock;
const callsTo = (suffix) => fetchMock.mock.calls.filter(([url]) => url.endsWith(suffix));

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken(null);
});
afterEach(() => vi.unstubAllGlobals());

describe("api()", () => {
  it("sends the bearer token, the cookie credentials and a JSON body", async () => {
    setAccessToken("tok");
    fetchMock.mockResolvedValue(json(200, { ok: true }));

    const data = await api("/users/me", { method: "PATCH", body: { displayName: "Maya" } });

    expect(data).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/users\/me$/);
    expect(init.method).toBe("PATCH");
    expect(init.credentials).toBe("include");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ displayName: "Maya" }));
  });

  it("omits the Authorization header with auth:false", async () => {
    setAccessToken("tok");
    fetchMock.mockResolvedValue(json(200, {}));
    await api("/auth/login", { method: "POST", body: {}, auth: false });
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it("returns null for 204 responses", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    expect(await api("/auth/logout", { method: "POST", auth: false })).toBeNull();
  });

  it("turns error responses into ApiError with code, message and field errors", async () => {
    fetchMock.mockResolvedValue(
      err(400, "VALIDATION_ERROR", "Invalid request.", [{ path: "email", message: "Bad email" }]),
    );
    const failure = await api("/auth/register", { method: "POST", body: {}, auth: false }).catch(
      (e) => e,
    );

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure.status).toBe(400);
    expect(failure.code).toBe("VALIDATION_ERROR");
    expect(failure.fieldErrors).toEqual({ email: "Bad email" });
  });

  it("copes with non-JSON error bodies", async () => {
    fetchMock.mockResolvedValue(new Response("<html>Bad gateway</html>", { status: 502 }));
    const failure = await api("/boards").catch((e) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure.status).toBe(502);
    expect(failure.code).toBe("HTTP_ERROR");
  });

  it("reports an unreachable server as NETWORK_ERROR", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const failure = await api("/boards").catch((e) => e);
    expect(failure.code).toBe("NETWORK_ERROR");
    expect(failure.status).toBe(0);
  });
});

describe("silent token refresh", () => {
  it("refreshes once on TOKEN_EXPIRED and retries the original request with the new token", async () => {
    setAccessToken("expired");
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith("/auth/refresh")) return json(200, { accessToken: "fresh", user: {} });
      return init.headers.Authorization === "Bearer fresh"
        ? json(200, { ok: 1 })
        : err(401, "TOKEN_EXPIRED");
    });

    expect(await api("/users/me")).toEqual({ ok: 1 });
    expect(callsTo("/auth/refresh")).toHaveLength(1);
    expect(callsTo("/users/me")).toHaveLength(2);
    expect(getAccessToken()).toBe("fresh");
  });

  it("also refreshes on UNAUTHENTICATED (e.g. token lost after a reload)", async () => {
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith("/auth/refresh")) return json(200, { accessToken: "fresh", user: {} });
      return init.headers.Authorization ? json(200, { ok: 1 }) : err(401, "UNAUTHENTICATED");
    });
    expect(await api("/users/me")).toEqual({ ok: 1 });
  });

  it("is single-flight: simultaneous expiries trigger exactly ONE refresh call", async () => {
    setAccessToken("expired");
    let release;
    const gate = new Promise((r) => (release = r));
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith("/auth/refresh")) {
        await gate; // hold the refresh open so all three requests pile up behind it
        return json(200, { accessToken: "fresh", user: {} });
      }
      return init.headers.Authorization === "Bearer fresh"
        ? json(200, { path: url })
        : err(401, "TOKEN_EXPIRED");
    });

    const all = Promise.all([api("/a"), api("/b"), api("/c")]);
    await vi.waitFor(() => expect(callsTo("/auth/refresh")).toHaveLength(1));
    release();
    await all;

    expect(callsTo("/auth/refresh")).toHaveLength(1);
  });

  it("does not loop: a request that is still 401 after refreshing fails", async () => {
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/auth/refresh")
        ? json(200, { accessToken: "fresh", user: {} })
        : err(401, "TOKEN_EXPIRED"),
    );
    const failure = await api("/users/me").catch((e) => e);
    expect(failure.code).toBe("TOKEN_EXPIRED");
    expect(callsTo("/auth/refresh")).toHaveLength(1);
    expect(callsTo("/users/me")).toHaveLength(2);
  });

  it("when the refresh fails: clears the token, notifies auth-lost, and surfaces the original 401", async () => {
    setAccessToken("expired");
    const lost = vi.fn();
    const off = onAuthLost(lost);
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/auth/refresh") ? err(401, "REFRESH_INVALID") : err(401, "TOKEN_EXPIRED"),
    );

    const failure = await api("/users/me").catch((e) => e);
    off();

    expect(failure.code).toBe("TOKEN_EXPIRED");
    expect(getAccessToken()).toBeNull();
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("never tries to refresh for auth:false calls (wrong password stays a plain 401)", async () => {
    fetchMock.mockResolvedValue(err(401, "INVALID_CREDENTIALS"));
    const failure = await api("/auth/login", { method: "POST", body: {}, auth: false }).catch(
      (e) => e,
    );
    expect(failure.code).toBe("INVALID_CREDENTIALS");
    expect(callsTo("/auth/refresh")).toHaveLength(0);
  });

  it("does not retry other 401s (e.g. REFRESH_INVALID) or other statuses", async () => {
    fetchMock.mockResolvedValue(err(403, "FORBIDDEN"));
    await api("/boards/1").catch(() => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("refreshSession()", () => {
  it("stores the new access token and returns the session", async () => {
    fetchMock.mockResolvedValue(json(200, { accessToken: "abc", user: { id: "u1" } }));
    const data = await refreshSession();
    expect(data.user.id).toBe("u1");
    expect(getAccessToken()).toBe("abc");
  });

  it("shares one request between concurrent callers, then allows a fresh one", async () => {
    // A Response body can only be read once, so each call needs its own instance.
    fetchMock.mockImplementation(async () => json(200, { accessToken: "abc", user: {} }));
    await Promise.all([refreshSession(), refreshSession()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await refreshSession();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("clears the token and rejects when there is no valid session", async () => {
    setAccessToken("stale");
    fetchMock.mockResolvedValue(err(401, "REFRESH_INVALID"));
    await expect(refreshSession()).rejects.toMatchObject({ code: "REFRESH_INVALID" });
    expect(getAccessToken()).toBeNull();
  });
});
