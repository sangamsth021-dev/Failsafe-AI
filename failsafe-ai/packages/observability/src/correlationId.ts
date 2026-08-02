import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

/**
 * Every inbound request/job gets one correlation ID that follows it through
 * every downstream call (model router, Stripe client, queue jobs). Storing
 * it in AsyncLocalStorage means we don't have to thread a `correlationId`
 * parameter through every function signature in the codebase — any code
 * running "inside" a `runWithCorrelationId` call can just ask for it.
 */

export interface RequestContext {
  correlationId: string;
  conversationId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function newCorrelationId(): string {
  return randomUUID();
}

export function runWithCorrelationId<T>(
  context: Partial<RequestContext> & { correlationId?: string },
  fn: () => T
): T {
  const ctx: RequestContext = {
    correlationId: context.correlationId ?? newCorrelationId(),
    conversationId: context.conversationId,
  };
  return storage.run(ctx, fn);
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}
