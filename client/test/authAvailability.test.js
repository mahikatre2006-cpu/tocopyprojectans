import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, onAuthLost, setAccessToken } from "../src/lib/api.js";
import { useAuthStore } from "../src/store/authStore.js";

// A server that is down is not the same as a session that is over (PRD M13-07).

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const err = (status, code) => json(status, { error: { code, message: code, details: [] } });

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  setAccessToken(null);
  useAuthStore.setState({ user: null, status: "loading", expired: false });
});
afterEach(() => vi.unstubAllGlobals());

describe("a refresh that fails because the server is unavailable", () => {
  it("does not sign the person out (503 from the refresh)", async () => {
    const lost = vi.fn();
    const off = onAuthLost(lost);
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/auth/refresh") ? err(503, "SERVICE_UNAVAILABLE") : err(401, "TOKEN_EXPIRED"),
    );
    const failure = await api("/users/me").catch((e) => e);
    off();
    expect(failure.code).toBe("TOKEN_EXPIRED");
    expect(lost).not.toHaveBeenCalled();
  });

  it("does not sign the person out when the network is down", async () => {
    const lost = vi.fn();
    const off = onAuthLost(lost);
    fetchMock.mockImplementation(async (url) => {
      if (url.endsWith("/auth/refresh")) throw new TypeError("Failed to fetch");
      return err(401, "TOKEN_EXPIRED");
    });
    await api("/users/me").catch(() => {});
    off();
    expect(lost).not.toHaveBeenCalled();
  });

  it("still signs the person out when the server says the session is really over", async () => {
    const lost = vi.fn();
    const off = onAuthLost(lost);
    fetchMock.mockImplementation(async (url) =>
      url.endsWith("/auth/refresh") ? err(401, "REFRESH_INVALID") : err(401, "TOKEN_EXPIRED"),
    );
    await api("/users/me").catch(() => {});
    off();
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

describe("starting the app while the server is unavailable", () => {
  it("says the server could not be reached, instead of pretending nobody is signed in", async () => {
    fetchMock.mockResolvedValue(err(503, "SERVICE_UNAVAILABLE"));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({
      status: "unavailable",
      user: null,
      expired: false,
    });
  });

  it("says the same when there is no network at all", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe("unavailable");
  });

  it("is signed out only when there really is no session (401)", async () => {
    fetchMock.mockResolvedValue(err(401, "REFRESH_INVALID"));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe("anonymous");
  });

  it("recovers by itself when it is tried again and the server is back", async () => {
    fetchMock.mockResolvedValueOnce(err(503, "SERVICE_UNAVAILABLE"));
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState().status).toBe("unavailable");

    fetchMock.mockResolvedValueOnce(
      json(200, { accessToken: "tok", user: { id: "u1", email: "a@b.c", displayName: "Ann" } }),
    );
    await useAuthStore.getState().bootstrap();
    expect(useAuthStore.getState()).toMatchObject({ status: "authenticated", expired: false });
  });
});
