import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
// apps/api/src -> apps/api -> apps -> <repo root>
config({ path: resolve(__dirname, "../../../.env") });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optional(name: string): string | undefined {
  return process.env[name] || undefined;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function float(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const env = {
  mode: (process.env.FAILSAFE_MODE ?? "dev") as "dev" | "live",
  databaseUrl: required("DATABASE_URL"),
  redisUrl: required("REDIS_URL", "redis://localhost:6379"),
  apiPort: int("API_PORT", 4000),

  anthropicApiKey: optional("ANTHROPIC_API_KEY"),
  anthropicPrimaryModel: process.env.ANTHROPIC_PRIMARY_MODEL ?? "claude-haiku-4-5-20251001",
  anthropicSecondaryModel: process.env.ANTHROPIC_SECONDARY_MODEL ?? "claude-sonnet-5",

  fallbackProviderBaseUrl: optional("FALLBACK_PROVIDER_BASE_URL"),
  fallbackProviderApiKey: optional("FALLBACK_PROVIDER_API_KEY"),
  fallbackProviderModel: optional("FALLBACK_PROVIDER_MODEL"),

  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",

  modelTimeoutMs: int("MODEL_TIMEOUT_MS", 8000),
  modelMaxRetries: int("MODEL_MAX_RETRIES", 2),
  circuitBreakerFailureThreshold: int("CIRCUIT_BREAKER_FAILURE_THRESHOLD", 5),
  circuitBreakerCooldownMs: int("CIRCUIT_BREAKER_COOLDOWN_MS", 30_000),
  escalationConfidenceThreshold: float("ESCALATION_CONFIDENCE_THRESHOLD", 0.55),
  escalationAmountLimitUsd: float("ESCALATION_AMOUNT_LIMIT_USD", 200),
};

export const isDevMode = env.mode !== "live";
