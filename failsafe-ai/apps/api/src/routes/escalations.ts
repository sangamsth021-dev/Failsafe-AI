import { Router } from "express";
import { repo } from "@failsafe-ai/db";

export function escalationsRouter(): Router {
  const router = Router();

  router.get("/", async (_req, res, next) => {
    try {
      const tickets = await repo.listOpenEscalations();
      res.json(tickets);
    } catch (error) {
      next(error);
    }
  });

  router.post("/:id/resolve", async (req, res, next) => {
    try {
      const { assignedAgent } = req.body ?? {};
      const resolved = await repo.resolveEscalationTicket(
        req.params.id,
        typeof assignedAgent === "string" ? assignedAgent : undefined
      );
      if (!resolved) {
        res.status(404).json({ error: "Escalation ticket not found" });
        return;
      }
      res.json(resolved);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
