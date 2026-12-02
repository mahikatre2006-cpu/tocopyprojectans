import { create } from "zustand";
import { ApiError, api, onAuthLost, refreshSession, setAccessToken } from "../lib/api.js";

/**
 * Auth state. status: "loading" (not yet known) | "authenticated" | "anonymous" |
 * "unavailable" (the server could not be reached to find out - the session may still be fine).
 * The access token itself is kept in lib/api.js (memory only); this store holds the user.
 */
export const useAuthStore = create((set) => {
  const signedIn = (data) => {
    setAccessToken(data.accessToken);
    set({ user: data.user, status: "authenticated", expired: false, lastEmail: data.user.email });
  };
  const signedOut = () => {
    setAccessToken(null);
    set({ user: null, status: "anonymous", expired: false });
  };

  return {
    status: "loading",
    user: null,
    // true when the login ran out while the app was in use (not a deliberate log out): the page
    // stays on screen and a dialog asks for the password again (M13-07)
    expired: false,
    lastEmail: null,

    /** The session cannot be renewed any more (called when a refresh fails, or the socket is refused). */
    sessionExpired() {
      setAccessToken(null);
      set((state) => ({
        user: null,
        status: "anonymous",
        // Several things can report the same loss (a request, the socket): the second report must
        // not undo the first, so an already-expired session stays expired.
        expired: state.status === "authenticated" || state.expired,
      }));
    },

    /** App start: try to resume a session through the refresh cookie. Never throws. */
    async bootstrap() {
      try {
        signedIn(await refreshSession());
      } catch (err) {
        // 401: there is no session. Anything else (server down, no network): we simply could not
        // find out - say so, instead of treating the person as signed out.
        if (err instanceof ApiError && err.status === 401) signedOut();
        else set({ user: null, status: "unavailable", expired: false });
      }
    },

    async register(values) {
      signedIn(await api("/auth/register", { method: "POST", body: values, auth: false }));
    },

    async login(values) {
      signedIn(await api("/auth/login", { method: "POST", body: values, auth: false }));
    },

    async logout() {
      try {
        await api("/auth/logout", { method: "POST", auth: false });
      } finally {
        signedOut(); // always clear local state, even if the network call failed
      }
    },

    async updateProfile(patch) {
      const data = await api("/users/me", { method: "PATCH", body: patch });
      setAccessToken(data.accessToken);
      set({ user: data.user });
    },
  };
});

// If a refresh fails while the app is in use, drop to the signed-out state (guards will redirect).
onAuthLost(() => useAuthStore.getState().sessionExpired());
