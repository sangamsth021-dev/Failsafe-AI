import { Router } from "express";
import { repo } from "@failsafe-ai/db";

export function deadLetterRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const jobs = await repo.listDeadLetterJobs();
      res.json(jobs);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
