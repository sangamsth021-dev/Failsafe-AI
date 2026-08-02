import Stripe from "stripe";

export function createStripeClient(secretKey: string): Stripe {
  if (!secretKey || secretKey === "sk_test_xxx") {
    throw new Error(
      "STRIPE_SECRET_KEY is not set to a real test-mode key. Get one from the Stripe " +
        "dashboard (Developers -> API keys, test mode) and set it in .env — never a live-mode key."
    );
  }
  if (secretKey.startsWith("sk_live_")) {
    // This project is scoped to Stripe test mode only, on purpose — see the PRD.
    throw new Error("Refusing to start with a live-mode Stripe key. Use a sk_test_ key.");
  }
  return new Stripe(secretKey, { apiVersion: "2025-02-24.acacia" });
}
