import pg from "pg";
import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { logger } from "@failsafe-ai/observability";

const __dirname = dirname(fileURLToPath(import.meta.url));
// packages/db/src -> packages/db -> packages -> <repo root>
config({ path: resolve(__dirname, "../../../.env") });

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const pool = new pg.Pool({
  connectionString: requiredEnv("DATABASE_URL"),
  max: 10,
  idleTimeoutMillis: 30_000,
});

pool.on("error", (err) => {
  // A background/idle client error must never crash the process — log and
  // let the pool recycle the connection. This is the same "don't let one
  // bad dependency take the whole system down" principle as everywhere else.
  logger.error("Unexpected Postgres pool error", { error: err.message });
});

export async function checkDbConnection(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
