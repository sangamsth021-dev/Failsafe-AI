import pino from "pino";
import { getRequestContext } from "./correlationId.js";

const isDev = process.env.NODE_ENV !== "production";

const base = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: process.env.SERVICE_NAME ?? "failsafe-ai" },
  timestamp: pino.stdTimeFunctions.isoTime,
  transport: isDev
    ? { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss.l" } }
    : undefined,
});

/**
 * Every log line automatically carries the current correlation/conversation
 * ID (if one is set in the async context) so that a single conversation's
 * entire trail — across the API, the model router, and the worker — can be
 * reconstructed with one query, without every call site remembering to pass
 * it in by hand.
 */
function withContext(fields: Record<string, unknown> = {}) {
  const ctx = getRequestContext();
  return {
    ...(ctx?.correlationId ? { correlationId: ctx.correlationId } : {}),
    ...(ctx?.conversationId ? { conversationId: ctx.conversationId } : {}),
    ...fields,
  };
}

export const logger = {
  info: (msg: string, fields?: Record<string, unknown>) => base.info(withContext(fields), msg),
  warn: (msg: string, fields?: Record<string, unknown>) => base.warn(withContext(fields), msg),
  error: (msg: string, fields?: Record<string, unknown>) => base.error(withContext(fields), msg),
  debug: (msg: string, fields?: Record<string, unknown>) => base.debug(withContext(fields), msg),
};

export type Logger = typeof logger;
