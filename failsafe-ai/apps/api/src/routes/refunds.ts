import { Router } from "express";
import { repo } from "@failsafe-ai/db";

export function refundsRouter(): Router {
  const router = Router();

  router.get("/:id", async (req, res, next) => {
    try {
      const refund = await repo.getRefundRequestById(req.params.id);
      if (!refund) {
        res.status(404).json({ error: "Refund request not found" });
        return;
      }
      res.json(refund);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
