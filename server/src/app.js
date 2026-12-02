import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { createAuthController } from "./controllers/authController.js";
import { createBoardController } from "./controllers/boardController.js";
import { createInviteController } from "./controllers/inviteController.js";
import { createMemberController } from "./controllers/memberController.js";
import { createAuthenticate } from "./middleware/authenticate.js";
import { createBoardAccess } from "./middleware/boardAccess.js";
import { createErrorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createRequireAllowedOrigin, createRequireDb } from "./middleware/guards.js";
import { createRateLimiters } from "./middleware/rateLimit.js";
import { createAuthRouter } from "./routes/auth.js";
import { createBoardsRouter } from "./routes/boards.js";
import { createHealthRouter } from "./routes/health.js";
import { createInvitesRouter } from "./routes/invites.js";
import { createUsersRouter } from "./routes/users.js";
import { createAuthService } from "./services/authService.js";
import { createBoardListService } from "./services/boardListService.js";
import { createBoardService } from "./services/boardService.js";
import { createInviteService } from "./services/inviteService.js";
import { createMemberService } from "./services/memberService.js";
import { noRealtime } from "./services/realtime.js";
import { hideInviteCode } from "./utils/redactUrl.js";

/**
 * Builds the Express app. Dependencies are injected so tests can run it without a listening port
 * (and, for the offline tests, without a database).
 *
 * Optional overrides, mainly for tests:
 *   limits         rate-limit settings
 *   realtime       tells people with a board open about changes (M8 passes the real one)
 *   authService    replaces the real auth logic
 *   boardService   replaces the real board logic
 *   boardListService replaces the real dashboard-list logic
 *   inviteService  replaces the real invite logic
 *   memberService  replaces the real member-management logic
 *   findMembership replaces the database lookup used by the board access check
 */
export function createApp({
  env,
  logger,
  getDbStatus,
  limits,
  realtime = noRealtime,
  authService,
  boardService,
  boardListService,
  inviteService,
  memberService,
  findMembership,
}) {
  const app = express();

  app.disable("x-powered-by");
  if (env.isProduction) app.set("trust proxy", 1); // behind a hosting proxy; needed for rate limiting and secure cookies

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === "/api/health" },
      // Keep request logs compact (and free of headers such as cookies/authorization).
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: hideInviteCode(req.url) }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin / non-browser requests (curl, server-to-server) send no Origin header.
        if (!origin || env.CLIENT_ORIGINS.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  const limiters = createRateLimiters(limits);
  const requireDb = createRequireDb(getDbStatus);
  const requireAllowedOrigin = createRequireAllowedOrigin(env);
  const authenticate = createAuthenticate(env);
  const requireBoardAccess = createBoardAccess({ lookup: findMembership });
  const authController = createAuthController({
    authService: authService ?? createAuthService({ env, logger }),
    env,
  });
  const boardController = createBoardController({
    boardService: boardService ?? createBoardService({ realtime }),
    boardListService: boardListService ?? createBoardListService(),
  });
  const inviteController = createInviteController({
    inviteService: inviteService ?? createInviteService({ env, logger, realtime }),
  });
  const memberController = createMemberController({
    memberService: memberService ?? createMemberService({ realtime }),
  });

  app.use("/api/health", createHealthRouter({ getDbStatus }));

  app.use("/api", limiters.api);
  app.use(
    "/api/auth",
    createAuthRouter({ controller: authController, limiters, requireDb, requireAllowedOrigin }),
  );
  app.use("/api/users", createUsersRouter({ controller: authController, authenticate, requireDb }));
  app.use(
    "/api/boards",
    createBoardsRouter({
      controller: boardController,
      memberController,
      inviteController,
      authenticate,
      requireDb,
      limiters,
      requireBoardAccess,
    }),
  );
  app.use(
    "/api",
    createInvitesRouter({ controller: inviteController, authenticate, requireDb, limiters }),
  );

  app.use("/api", notFoundHandler);
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
