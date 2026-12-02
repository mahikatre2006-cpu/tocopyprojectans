import { Router } from "express";

/**
 * GET /api/health -> { status, db, uptime }
 * db: "up" | "down" | "not_configured" (honest about the database, never hides a failure)
 */
export function createHealthRouter({ getDbStatus }) {
  const router = Router();

  router.get("/", (req, res) => {
    res.json({
      status: "ok",
      db: getDbStatus(),
      uptime: Math.round(process.uptime()),
    });
  });

  return router;
}
