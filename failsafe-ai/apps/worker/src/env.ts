import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
// apps/worker/src -> apps/worker -> apps -> <repo root>
config({ path: resolve(__dirname, "../../../.env") });

function requiredEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const env = {
  mode: (process.env.FAILSAFE_MODE ?? "dev") as "dev" | "live",
  redisUrl: requiredEnv("REDIS_URL", "redis://localhost:6379"),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  circuitBreakerFailureThreshold: int("CIRCUIT_BREAKER_FAILURE_THRESHOLD", 5),
  circuitBreakerCooldownMs: int("CIRCUIT_BREAKER_COOLDOWN_MS", 30_000),
  /** How often the dead-letter table is scanned for jobs to reprocess. */
  scanIntervalMs: int("DEAD_LETTER_SCAN_INTERVAL_MS", 15_000),
};

export const isDevMode = env.mode !== "live";
