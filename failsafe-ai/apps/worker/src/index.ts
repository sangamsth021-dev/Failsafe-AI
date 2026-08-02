import { Queue, Worker, type Job } from "bullmq";
import { logger } from "@failsafe-ai/observability";
import { repo } from "@failsafe-ai/db";
import { env } from "./env.js";
import { createQueueConnection, scheduleDeadLetterScan, SCAN_QUEUE_NAME, REPROCESS_QUEUE_NAME } from "./queue.js";
import { buildRefundClient } from "./refundClientFactory.js";
import { reprocessDeadLetterJob } from "./processors/refundReprocessor.js";

async function main() {
  const connection = createQueueConnection();
  const refundClient = buildRefundClient();

  const scanQueue = new Queue(SCAN_QUEUE_NAME, { connection });
  const reprocessQueue = new Queue(REPROCESS_QUEUE_NAME, { connection });

  // Scanner: finds unresolved refund dead-letter rows and enqueues one
  // reprocess job per row. jobId = the row's own id, so a scan that fires
  // while a previous attempt is still in flight can't pile up duplicate
  // jobs for the same row — BullMQ just no-ops the duplicate add.
  const scanWorker = new Worker(
    SCAN_QUEUE_NAME,
    async () => {
      const unresolved = await repo.listUnresolvedDeadLetterJobs("refund.create");
      for (const job of unresolved) {
        await reprocessQueue.add(
          "reprocess-refund",
          { deadLetterJobId: job.id },
          { jobId: job.id, attempts: 3, backoff: { type: "exponential", delay: 2000 } }
        );
      }
      if (unresolved.length > 0) {
        logger.info(`Dead-letter scan enqueued ${unresolved.length} refund(s) for reprocessing`);
      }
    },
    { connection }
  );

  // Reprocessor: each job here carries ITS OWN BullMQ-level attempts and
  // backoff (set above) — a layer that survives the worker process itself
  // crashing mid-attempt, distinct from RefundClient's in-process
  // retry+circuit-breaker, which only survives a single transient blip.
  const reprocessWorker = new Worker(
    REPROCESS_QUEUE_NAME,
    async (job: Job<{ deadLetterJobId: string }>) => {
      const row = await repo.getDeadLetterJobById(job.data.deadLetterJobId);
      if (!row) {
        logger.warn("Reprocess job references a dead-letter row that no longer exists", {
          deadLetterJobId: job.data.deadLetterJobId,
        });
        return;
      }

      const outcome = await reprocessDeadLetterJob(refundClient, row);
      if (outcome === "still_failing") {
        // Throwing tells BullMQ this attempt failed, so its own
        // attempts/backoff config decides whether and when to retry.
        throw new Error(`Refund for dead-letter job ${row.id} is still failing after reprocessing`);
      }
    },
    { connection }
  );

  scanWorker.on("failed", (job, err) => logger.error("Dead-letter scan failed", { jobId: job?.id, error: err.message }));
  reprocessWorker.on("failed", (job, err) =>
    logger.warn("Refund reprocess attempt failed — BullMQ will retry per its backoff config", {
      jobId: job?.id,
      attemptsMade: job?.attemptsMade,
      error: err.message,
    })
  );
  reprocessWorker.on("completed", (job) => logger.info("Refund reprocess job completed", { jobId: job.id }));

  await scheduleDeadLetterScan(scanQueue);
  logger.info(`FailSafe AI worker started — scanning dead-letter queue every ${env.scanIntervalMs}ms`, {
    mode: env.mode,
  });

  const shutdown = async () => {
    logger.info("Worker shutting down...");
    await Promise.all([scanWorker.close(), reprocessWorker.close(), scanQueue.close(), reprocessQueue.close()]);
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  logger.error("Worker failed to start", { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
