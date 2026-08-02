import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { env } from "./env.js";

export const SCAN_QUEUE_NAME = "dead-letter-scan";
export const REPROCESS_QUEUE_NAME = "refund-reprocess";

export function createQueueConnection(): Redis {
  // BullMQ blocks on this connection internally and requires this exact
  // setting — it manages its own retry behavior for Redis commands.
  return new Redis(env.redisUrl, { maxRetriesPerRequest: null });
}

/**
 * Registers the repeatable scan job idempotently. Clearing any existing
 * repeatable schedule first avoids BullMQ accumulating duplicate schedules
 * across worker restarts, which is a well-known footgun otherwise.
 */
export async function scheduleDeadLetterScan(scanQueue: Queue): Promise<void> {
  const existing = await scanQueue.getRepeatableJobs();
  await Promise.all(existing.map((j) => scanQueue.removeRepeatableByKey(j.key)));
  await scanQueue.add("scan", {}, { repeat: { every: env.scanIntervalMs }, jobId: "dead-letter-scan" });
}
