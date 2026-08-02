import { Router } from "express";
import type { ModelRouter } from "@failsafe-ai/model-router";
import type { RefundClient } from "@failsafe-ai/stripe-client";
import { handleChatTurn } from "../services/chatService.js";

export function chatRouter(modelRouter: ModelRouter, refundClient: RefundClient): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    try {
      const { customerRef, conversationId, message, orderId, amountCents } = req.body ?? {};
      if (!customerRef || typeof customerRef !== "string") {
        res.status(400).json({ error: "customerRef is required" });
        return;
      }
      if (!message || typeof message !== "string") {
        res.status(400).json({ error: "message is required" });
        return;
      }

      const result = await handleChatTurn(modelRouter, refundClient, {
        customerRef,
        conversationId: typeof conversationId === "string" ? conversationId : undefined,
        message,
        orderId: typeof orderId === "string" ? orderId : undefined,
        amountCents: typeof amountCents === "number" ? amountCents : undefined,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
