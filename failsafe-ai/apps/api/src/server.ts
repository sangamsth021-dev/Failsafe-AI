import express, { type ErrorRequestHandler } from "express";
import { env, isDevMode } from "./env.js";
import { logger } from "@failsafe-ai/observability";
import type { ModelTier } from "@failsafe-ai/model-router";
import type { CallTier } from "@failsafe-ai/db";
import { requestContext } from "./middleware/requestContext.js";
import { buildModelRouter } from "./modelRouterFactory.js";
import { buildRefundClient } from "./refundClientFactory.js";
import { repo } from "@failsafe-ai/db";
import { chatRouter } from "./routes/chat.js";
import { refundsRouter } from "./routes/refunds.js";
import { escalationsRouter } from "./routes/escalations.js";
import { policiesRouter } from "./routes/policies.js";
import { healthRouter } from "./routes/health.js";
import { metricsRouter } from "./routes/metrics.js";
import { chaosRouter } from "./routes/chaos.js";
import { deadLetterRouter } from "./routes/deadLetter.js";

function toCallTier(tier: ModelTier): CallTier {
  switch (tier) {
    case "primary":
      return "PRIMARY";
    case "secondary":
      return "SECONDARY";
    case "rule_based":
      return "RULE_BASED";
  }
}

export function createServer() {
  const app = express();
  app.use(express.json());
  app.use(requestContext);

  // One router/client per process, not per-request — their circuit breaker
  // state is exactly the thing that needs to persist across requests.
  const modelRouter = buildModelRouter((attempt) => {
    repo
      .insertModelCallLog({
        conversationId: attempt.conversationId,
        tier: toCallTier(attempt.tier),
        modelName: attempt.modelName,
        attemptNumber: attempt.attemptNumber,
        success: attempt.success,
        errorCode: attempt.errorCode,
        latencyMs: attempt.latencyMs,
      })
      .catch((err) =>
        logger.error("Failed to persist model call log", {
          error: err instanceof Error ? err.message : String(err),
        })
      );
  });
  const refundClient = buildRefundClient();

  app.use("/api/chat", chatRouter(modelRouter, refundClient));
  app.use("/api/refunds", refundsRouter());
  app.use("/api/escalations", escalationsRouter());
  app.use("/api/policies", policiesRouter());
  app.use("/api/health", healthRouter());
  app.use("/api/metrics", metricsRouter());
  app.use("/api/dead-letter", deadLetterRouter());
  if (isDevMode) app.use("/api/chaos", chaosRouter());

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    logger.error("Unhandled request error", { error: err instanceof Error ? err.message : String(err) });
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);

  return app;
}

const isDirectRun = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isDirectRun) {
  const app = createServer();
  app.listen(env.apiPort, () => {
    logger.info(`FailSafe AI API listening on :${env.apiPort}`, { mode: env.mode });
  });
}
