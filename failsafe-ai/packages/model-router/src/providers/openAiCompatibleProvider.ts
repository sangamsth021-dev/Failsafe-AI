import type { ModelProvider, ModelRequest, ModelTier } from "../types.js";
import { NonRetryableProviderError, RetryableProviderError, TimeoutError } from "@failsafe-ai/reliability-kit";

export interface OpenAiCompatibleOptions {
  /** e.g. https://api.groq.com/openai/v1, https://api.together.xyz/v1, https://api.openai.com/v1 */
  baseUrl: string;
  apiKey: string;
  model: string;
  tier: ModelTier;
  timeoutMs?: number;
}

/**
 * Deliberately provider-agnostic: any service exposing an OpenAI-compatible
 * /chat/completions endpoint works here (OpenAI itself, Groq, Together,
 * Fireworks, a self-hosted vLLM box, ...). The point of this tier isn't
 * "a specific second vendor" — it's that a total outage of your *primary*
 * provider (Anthropic) doesn't take the whole system down with it, because
 * this tier doesn't share any infrastructure with it.
 */
export class OpenAiCompatibleProvider implements ModelProvider {
  readonly name: string;
  readonly tier: ModelTier;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly timeoutMs: number;

  constructor(options: OpenAiCompatibleOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.tier = options.tier;
    this.name = options.model;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  async complete(request: ModelRequest): Promise<{ text: string; confidence: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          messages: [
            {
              role: "system",
              content:
                "You are a customer support agent. Ground every claim strictly in the provided " +
                "policy text. End with a line 'CONFIDENCE: <0-1>'.",
            },
            ...(request.history ?? []),
            {
              role: "user",
              content: `POLICY:\n${request.policyContext ?? "(none on file)"}\n\nMESSAGE:\n${request.userMessage}`,
            },
          ],
        }),
      });

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const body = await res.text().catch(() => "");
        const message = `OpenAI-compatible endpoint returned ${res.status}: ${body.slice(0, 200)}`;
        throw retryable
          ? new RetryableProviderError(message, `HTTP_${res.status}`)
          : new NonRetryableProviderError(message, `HTTP_${res.status}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new RetryableProviderError("Empty completion from fallback provider", "EMPTY_RESPONSE");
      }

      const match = content.match(/CONFIDENCE:\s*([0-9]*\.?[0-9]+)/i);
      const confidence = match ? Math.max(0, Math.min(1, parseFloat(match[1]!))) : 0.55;
      return { text: content.replace(/CONFIDENCE:\s*[0-9]*\.?[0-9]+/i, "").trim(), confidence };
    } catch (error) {
      if (controller.signal.aborted) {
        throw new TimeoutError(`Fallback provider call exceeded ${this.timeoutMs}ms`);
      }
      if (error instanceof RetryableProviderError || error instanceof NonRetryableProviderError) throw error;
      throw new RetryableProviderError(error instanceof Error ? error.message : "Unknown fallback provider error");
    } finally {
      clearTimeout(timer);
    }
  }
}
