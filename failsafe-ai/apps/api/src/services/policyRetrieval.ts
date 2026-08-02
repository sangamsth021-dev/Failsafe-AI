import { repo } from "@failsafe-ai/db";

export const DEFAULT_STORE_ID = "demo-store";

/**
 * MVP scope (see PRD section 5): a plain per-store lookup, not a vector
 * search. This is intentional — semantic retrieval only pays off once
 * there's more than one policy document per store, and adding it now would
 * mean depending on an embeddings API call this project's dev mode doesn't
 * make. Ground truth still comes from real policy text either way; only the
 * retrieval strategy is simplified.
 */
export async function retrievePolicyContext(storeId: string = DEFAULT_STORE_ID): Promise<string | undefined> {
  const doc = await repo.getLatestPolicyForStore(storeId);
  return doc?.content;
}

/**
 * Phase 2 growth path, once policy docs carry a real embedding: replace the
 * call above with a cosine-similarity search against pgvector, e.g.
 *
 *   SELECT content FROM policy_documents
 *   WHERE "storeId" = $1
 *   ORDER BY embedding <=> $2::vector
 *   LIMIT 3
 *
 * where $2 is the embedding of the customer's message (via an embeddings
 * API call this MVP intentionally doesn't make yet).
 */
