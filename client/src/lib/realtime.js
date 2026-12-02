import { io } from "socket.io-client";
import { EVENTS, RECONNECT_BACKOFF } from "@boardly/shared";
import { SOCKET_URL } from "./config.js";
import { getAccessToken, refreshSession } from "./api.js";
import { realTimers } from "./timers.js";

const JOIN_TIMEOUT_MS = 10_000;
const SUBMIT_TIMEOUT_MS = 15_000;

/** How long to wait before reconnect attempt number `attempt` (0, 1, 2 ...): grows, with a little randomness. */
export function backoffDelay(attempt, random = Math.random) {
  const { initialMs, factor, maxMs, jitter } = RECONNECT_BACKOFF;
  const base = Math.min(maxMs, initialMs * factor ** attempt);
  return Math.round(base * (1 + (random() * 2 - 1) * jitter));
}

/**
 * The ONE place that talks to the live connection (PRD M8-11). Screens and tools never touch the
 * socket; they use this class, which
 *   - connects with the current access token and reconnects by itself when the line drops,
 *   - refreshes the token when the server says it has expired,
 *   - reports its state: "connecting" | "connected" | "reconnecting" | "offline",
 *   - passes every event from the server on to whoever listened with on().
 *
 *   const client = new RealtimeClient();
 *   client.on("state", (state) => ...);
 *   client.on("ops:applied", (message) => ...);
 *   client.connect();
 *
 * The constructor options exist so tests can swap in fakes.
 */
export class RealtimeClient {
  constructor({
    url = SOCKET_URL,
    getToken = getAccessToken,
    refreshToken = refreshSession,
    socketFactory = io,
    timers = realTimers,
    browser = typeof window === "undefined" ? null : window,
  } = {}) {
    this.url = url;
    this.getToken = getToken;
    this.refreshToken = refreshToken;
    this.socketFactory = socketFactory;
    this.timers = timers;
    this.browser = browser;

    this.socket = null;
    this.state = "connecting";
    this.listeners = new Map(); // event name -> Set of functions
    this.retryTimer = null;
    this.attempt = 0;
    this.closed = false;

    this.onBrowserOffline = () => this.setState("offline");
    this.onBrowserOnline = () => {
      if (this.socket && !this.socket.connected) this.retryNow();
    };
  }

  // --- listening ----------------------------------------------------------------------------------

  /** Listen to a server event (or to "state" / "connect" / "authLost"). Returns a function that stops listening. */
  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event)?.delete(listener);
  }

  dispatch(event, payload) {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    this.dispatch("state", state);
  }

  // --- connecting ---------------------------------------------------------------------------------

  connect() {
    this.closed = false;
    this.socket = this.socketFactory(this.url, {
      // Read on every (re)connect, so a refreshed token is used automatically.
      auth: (done) => done({ token: this.getToken() }),
      reconnectionDelay: RECONNECT_BACKOFF.initialMs,
      reconnectionDelayMax: RECONNECT_BACKOFF.maxMs,
      randomizationFactor: RECONNECT_BACKOFF.jitter,
    });

    this.socket.on("connect", () => {
      this.attempt = 0;
      this.setState("connected");
      this.dispatch("connect");
    });

    this.socket.on("disconnect", (reason) => {
      if (this.closed) return;
      this.setState(this.isBrowserOnline() ? "reconnecting" : "offline");
      // The server hung up on purpose (for example it was restarted): the library will not retry.
      if (reason === "io server disconnect") this.scheduleRetry();
    });

    this.socket.on("connect_error", (error) => this.handleConnectError(error));
    this.socket.onAny((event, payload) => this.dispatch(event, payload));

    this.browser?.addEventListener("offline", this.onBrowserOffline);
    this.browser?.addEventListener("online", this.onBrowserOnline);
    if (!this.isBrowserOnline()) this.setState("offline");
  }

  isBrowserOnline() {
    return this.browser?.navigator?.onLine !== false;
  }

  /** The server refused the handshake, or it could not be reached. */
  async handleConnectError(error) {
    if (this.closed) return;
    this.setState(this.isBrowserOnline() ? "reconnecting" : "offline");

    const code = error?.data?.code;
    if (code === "TOKEN_EXPIRED" || code === "UNAUTHENTICATED") {
      try {
        await this.refreshToken(); // the next attempt reads the new token
      } catch {
        this.dispatch("authLost"); // the session is gone: the app will send the person to log in
        return;
      }
    }
    // A refusal from the server is final for the library, so we schedule the next try ourselves.
    if (this.socket && !this.socket.active) this.scheduleRetry();
  }

  scheduleRetry() {
    if (this.closed || this.retryTimer !== null) return;
    const delay = backoffDelay(this.attempt);
    this.attempt += 1;
    this.retryTimer = this.timers.set(() => {
      this.retryTimer = null;
      if (!this.closed) this.socket?.connect();
    }, delay);
  }

  retryNow() {
    if (this.retryTimer !== null) {
      this.timers.clear(this.retryTimer);
      this.retryTimer = null;
    }
    this.attempt = 0;
    this.socket?.connect();
  }

  // --- talking ------------------------------------------------------------------------------------

  /** Ask to open a board. Resolves with the server's answer { ok, role, elements, ... }. */
  joinBoard(boardId) {
    return this.socket.timeout(JOIN_TIMEOUT_MS).emitWithAck(EVENTS.BOARD_JOIN, { boardId });
  }

  leaveBoard(boardId) {
    return this.socket.timeout(JOIN_TIMEOUT_MS).emitWithAck(EVENTS.BOARD_LEAVE, { boardId });
  }

  /** Send a batch of changes. Resolves with { ok, batchId, results }; rejects when no answer comes. */
  submitOps(boardId, batchId, ops) {
    return this.socket
      .timeout(SUBMIT_TIMEOUT_MS)
      .emitWithAck(EVENTS.OPS_SUBMIT, { boardId, batchId, ops });
  }

  /** Send something that may be dropped (previews): never queued while the line is down. */
  sendVolatile(event, payload) {
    if (this.socket?.connected) this.socket.volatile.emit(event, payload);
  }

  get connected() {
    return Boolean(this.socket?.connected);
  }

  close() {
    this.closed = true;
    if (this.retryTimer !== null) this.timers.clear(this.retryTimer);
    this.retryTimer = null;
    this.browser?.removeEventListener("offline", this.onBrowserOffline);
    this.browser?.removeEventListener("online", this.onBrowserOnline);
    this.socket?.close();
    this.listeners.clear();
  }
}
