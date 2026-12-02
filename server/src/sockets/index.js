import { Server } from "socket.io";
import {
  MAX_SOCKET_PAYLOAD_BYTES,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
} from "@boardly/shared";
import { verifyAccessToken } from "../utils/tokens.js";
import { registerBoardHandlers } from "./boardHandlers.js";

/**
 * Handshake authentication (M1-10). The client connects with `io(url, { auth: { token } })`.
 * A missing/invalid/expired token is refused with a `connect_error` whose `data.code` is
 * UNAUTHENTICATED or TOKEN_EXPIRED, so the client can refresh its token and reconnect.
 * Verified identity is stored on socket.data.user. (Per-board membership is checked in M8.)
 */
export function createSocketAuth(env) {
  return function socketAuth(socket, next) {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string" || !token) {
        const err = new Error("Authentication required.");
        err.data = { code: "UNAUTHENTICATED" };
        return next(err);
      }
      socket.data.user = verifyAccessToken(token, env);
      return next();
    } catch (appError) {
      const err = new Error(appError.message);
      err.data = { code: appError.code ?? "UNAUTHENTICATED" };
      return next(err);
    }
  };
}

/**
 * Socket.IO server, attached to the same HTTP server as Express with the same CORS policy.
 * Board and change handlers live in boardHandlers.js; M9 adds cursors.
 *
 *   realtime        the object the REST routes use to reach connected people (it is attached here)
 *   elementService  loads and saves what is drawn on boards
 *   snapshotLimits  { threshold, chunkSize }: when a board opens in chunks (tests use small numbers)
 */
export function createSocketServer(
  httpServer,
  { env, logger, realtime, elementService, snapshotLimits },
) {
  const io = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGINS, credentials: true },
    maxHttpBufferSize: MAX_SOCKET_PAYLOAD_BYTES,
    // Compression is OFF on purpose (M14-05): with it on, the server treated its connections as busy
    // and dropped ~94% of cursor and live-stroke messages with 20 people drawing; off, ~89% arrive.
    perMessageDeflate: false,
    pingInterval: SOCKET_PING_INTERVAL_MS,
    pingTimeout: SOCKET_PING_TIMEOUT_MS,
  });

  io.use(createSocketAuth(env));
  realtime?.attach(io);

  io.on("connection", (socket) => {
    logger.debug({ socketId: socket.id, userId: socket.data.user.id }, "socket connected");
    if (realtime && elementService) {
      registerBoardHandlers({ io, socket, realtime, elementService, logger, snapshotLimits });
    }
    socket.on("disconnect", (reason) => {
      logger.debug({ socketId: socket.id, reason }, "socket disconnected");
    });
  });

  return io;
}
