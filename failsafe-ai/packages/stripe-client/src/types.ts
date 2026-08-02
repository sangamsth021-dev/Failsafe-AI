export interface CreateRefundInput {
  /**
   * MUST be generated and persisted by the caller (against the RefundRequest
   * row) BEFORE this function is called — see refundClient.ts for why.
   */
  idempotencyKey: string;
  paymentIntentId: string;
  amountCents: number;
  reason?: "requested_by_customer" | "duplicate" | "fraudulent";
}

export type RefundOutcome = "succeeded" | "pending" | "failed";

export interface RefundResult {
  status: RefundOutcome;
  stripeRefundId?: string;
  errorCode?: string;
  errorMessage?: string;
}

/**
 * The subset of the Stripe SDK this package actually calls. Real code gets
 * a real `Stripe` instance (see stripeClientFactory.ts); tests inject a
 * fake that implements just this shape — no network, no real key needed.
 */
export interface StripeRefundsClient {
  refunds: {
    create(
      params: {
        payment_intent: string;
        amount: number;
        reason?: "requested_by_customer" | "duplicate" | "fraudulent";
      },
      options?: { idempotencyKey?: string }
    ): Promise<{ id: string; status: string | null }>;
  };
}
