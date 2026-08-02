import { Router } from "express";
import { repo } from "@failsafe-ai/db";
import { DEFAULT_STORE_ID } from "../services/policyRetrieval.js";

export function policiesRouter(): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    try {
      const { storeId, title, content } = req.body ?? {};
      if (!title || !content) {
        res.status(400).json({ error: "title and content are required" });
        return;
      }
      const doc = await repo.createPolicyDocument({
        storeId: typeof storeId === "string" && storeId ? storeId : DEFAULT_STORE_ID,
        title,
        content,
      });
      res.status(201).json(doc);
    } catch (error) {
      next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const storeId = typeof req.query.storeId === "string" ? req.query.storeId : DEFAULT_STORE_ID;
      const doc = await repo.getLatestPolicyForStore(storeId);
      res.json(doc ?? null);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
