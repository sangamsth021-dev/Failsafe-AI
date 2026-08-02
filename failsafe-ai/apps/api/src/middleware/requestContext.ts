import type { NextFunction, Request, Response } from "express";
import { newCorrelationId, runWithCorrelationId, logger } from "@failsafe-ai/observability";

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const correlationId = (req.header("x-correlation-id") || newCorrelationId()).toString();
  res.setHeader("x-correlation-id", correlationId);

  const startedAt = Date.now();
  runWithCorrelationId({ correlationId }, () => {
    res.on("finish", () => {
      logger.info(`${req.method} ${req.originalUrl} -> ${res.statusCode}`, {
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        latencyMs: Date.now() - startedAt,
      });
    });
    next();
  });
}
