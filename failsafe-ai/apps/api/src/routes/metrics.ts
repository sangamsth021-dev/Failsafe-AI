import { Router } from "express";
import { metrics } from "@failsafe-ai/observability";

export function metricsRouter(): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.set("Content-Type", "text/plain; version=0.0.4");
    res.send(metrics.render());
  });

  return router;
}
