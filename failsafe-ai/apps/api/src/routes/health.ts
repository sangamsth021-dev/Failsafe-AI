import { Router } from "express";
import { checkDbConnection } from "@failsafe-ai/db";
import { redis } from "../redisClient.js";
import { env } from "../env.js";

export function healthRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const [dbOk, redisOk] = await Promise.all([
      checkDbConnection(),
      redis
        .ping()
        .then(() => true)
        .catch(() => false),
    ]);
    const healthy = dbOk && redisOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      db: dbOk,
      redis: redisOk,
      mode: env.mode,
    });
  });

  return router;
}
