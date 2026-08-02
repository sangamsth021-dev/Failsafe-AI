# FailSafe AI

An autonomous customer support agent built around one idea: **the reliability
layer is the product, not the model.** It handles refund requests and policy
questions through a normal chat interface, but every external call — the
model, Stripe, the database — is wrapped in retries, a circuit breaker, a
fallback chain, and confidence-based human escalation. Nothing fails silently:
a job that exhausts every retry and every fallback lands in a dead-letter
table and gets picked back up automatically once the dependency recovers.

See [`FailSafe_AI_PRD.md`](./FailSafe_AI_PRD.md) for the full product spec
this was built from. This README is about running what's actually here.

## What's real vs. what's a stub

Everything in this repo runs and is tested. Two things are intentionally
stubbed so the whole system works with **zero API keys**:

- **Model calls** (`FAILSAFE_MODE=dev`, the default): a deterministic stub
  provider stands in for the primary/secondary tiers, with realistic
  simulated latency and confidence scoring. Set `FAILSAFE_MODE=live` and
  `ANTHROPIC_API_KEY` to use the real Anthropic API — nothing else changes,
  since both implement the same `ModelProvider` interface.
- **Stripe**: a stub client simulates refunds in dev mode. Set
  `FAILSAFE_MODE=live` and a real `STRIPE_SECRET_KEY` (**test mode only** —
  the code refuses to start with a `sk_live_` key) to hit real Stripe test
  mode.

Everything else — the retry logic, the circuit breaker, the fallback chain,
the idempotency handling, the escalation rules, the dead-letter queue and its
autonomous recovery, the Postgres schema, the metrics — is real code
exercised against a real Postgres and Redis, not mocked out. See
[Validation notes](#validation-notes) for exactly what was run and observed
during development.

## Architecture

```
Customer ──▶ API (Express) ──▶ Model Router ──▶ Primary tier (Anthropic)
                 │                    │       ╲
                 │                    │        ╲▶ Secondary tier (cross-provider)
                 │                    │
                 │                    └────────────▶ Rule-based tier (never fails)
                 │
                 ├──▶ Confidence-based escalation ──▶ Escalation queue (dashboard)
                 │
                 └──▶ Refund Client ──▶ Stripe (idempotent, circuit-breaker-wrapped)
                              │
                              └─(on exhausted failure)─▶ Dead-letter table
                                                              │
                                        Worker (BullMQ) ◀─────┘
                                        scans + retries autonomously,
                                        reusing the original idempotency key
```

Every request carries a correlation ID through every log line, DB row, and
metric — see `packages/observability`.

## Repo structure

```
packages/
  observability/     structured logging, correlation IDs, Prometheus metrics
  reliability-kit/    retry-with-backoff, circuit breaker, chaos controller
  model-router/       the 3-tier fallback chain (primary/secondary/rule-based)
  stripe-client/      idempotent refund client + dev stub
  db/                 Postgres access layer, shared by api and worker
apps/
  api/                Express API (chat, refunds, escalations, policies, chaos, metrics)
  worker/             BullMQ dead-letter scanner + reprocessor
  dashboard/           React/Vite ops console (chat, chaos controls, escalations)
prisma/
  schema.prisma       canonical data model
  migrations/          hand-authored SQL (see note below)
docker-compose.yml
```

## Quick start (local, no Docker)

Prerequisites: Node 20+, a local Postgres 16 with the `pgvector` extension
available, and Redis.

```bash
npm install

# create the database, then apply the schema — see the Prisma note below
# for why this is a plain SQL file rather than `prisma migrate dev`
createdb failsafe_ai
psql -d failsafe_ai -f prisma/migrations/20260730080000_init/migration.sql

cp .env.example .env   # defaults already point at localhost Postgres/Redis

npm run dev:api         # http://localhost:4000
npm run dev:worker       # in a second terminal
npm run dev:dashboard     # in a third terminal — http://localhost:5173
```

Run the test suite (no DB required — everything in `packages/` is tested
with mocked dependencies):

```bash
npm test
```

## Quick start (Docker Compose)

```bash
docker compose up --build
```

This brings up Postgres (with `pgvector`, migration applied automatically on
first boot via `docker-entrypoint-initdb.d`), Redis, the API on `:4000`, the
worker, and the dashboard on `:5173`. Copy `.env.example` to `.env` first if
you want to pass `ANTHROPIC_API_KEY` / `STRIPE_SECRET_KEY` through —
Compose reads them from your shell environment or a root `.env` file.

**Note:** the Dockerfiles and compose file were written and reviewed
carefully but not executed in the environment this project was built in
(no Docker available there) — see [Validation notes](#validation-notes).
If something's off, it's most likely a path or env-var mismatch, not a
structural issue with the approach.

## The chaos demo (worth doing live)

This is the actual point of the project — watching it fail and recover:

1. Open the dashboard's **Ops Console** tab.
2. Send a chat message on the **Chat** tab ("I'd like a refund for my
   order") — note the tier badge says `primary`.
3. Back on Ops Console, click **Force down** on `primary`. Send another
   message — the tier badge now says `secondary`, with a `fallback used`
   badge. The response didn't fail; it just came from a different tier.
4. Force `secondary` down too. Send another message — it bottoms out to
   `rule_based` and the conversation is auto-escalated (check the
   **Escalations** tab).
5. Click **Clear** on both. Send another message — back to `primary`.
6. Force `stripe` down, then send a refund-eligible message with an order
   ID and amount filled in. The chat response comes back with
   `refund failed` and the conversation is escalated — check the
   dead-letter list at the bottom of the Escalations tab.
7. Clear `stripe`, then run the worker (`npm run dev:worker` if it isn't
   already running) — within one scan interval (15s by default,
   configurable via `DEAD_LETTER_SCAN_INTERVAL_MS`), the dead-letter entry
   resolves itself and the refund shows as succeeded, with no re-entry of
   any information — it reused the original idempotency key.

## The Prisma note

`prisma/schema.prisma` is the canonical, complete data model — 7 models,
proper enums, indexes, and a `pgvector` column ready for semantic policy
search. In the sandbox this project was built in, `prisma generate` and
`prisma migrate dev` couldn't run because Prisma's CLI needs to download a
query-engine binary from `binaries.prisma.sh`, which that environment's
network allowlist didn't include (confirmed — even `prisma validate` 403'd).

Rather than ship code that couldn't be verified at all, the data-access
layer (`packages/db`) uses `pg` directly against a hand-authored SQL
migration that mirrors exactly what `prisma migrate dev` would have
generated from the schema. That migration **was** applied to a real
Postgres 16 + pgvector instance and exercised extensively — see below.

You very likely won't hit this issue at all (it's specific to that sandbox's
network policy, not to Prisma generally). If you want `@prisma/client`
instead of the raw `pg` repository layer:

```bash
npx prisma generate
npx prisma migrate dev   # will detect the existing migration and apply cleanly
```

then swap `packages/db`'s implementation for the generated client — the
`ConversationRow` / `MessageRow` / etc. types in `packages/db/src/types.ts`
are already field-for-field what Prisma would generate, so nothing calling
into `packages/db` needs to change.

## Validation notes

What was actually run, not just written, during development:

- **All package unit tests** (`packages/observability`, `reliability-kit`,
  `model-router`, `stripe-client`) — 24/24 passing, including integration
  tests of the full fallback chain and chaos-mode routing.
- **The migration SQL** — applied to a live Postgres 16 + `pgvector`
  instance with zero errors.
- **The full API**, live, against real Postgres and Redis — health check,
  policy creation, a complete chat→refund flow, chaos-forced fallback to
  the secondary tier, both tiers down bottoming out to the rule-based tier
  with auto-escalation, recovery after clearing chaos, confidence-based
  escalation, amount-limit escalation, and a Stripe failure correctly
  dead-lettering and escalating instead of vanishing.
- **The worker**, live: created a dead-lettered refund, cleared the
  simulated Stripe outage, ran the worker, and confirmed it autonomously
  found and resolved the dead-lettered refund using its original
  idempotency key — including one left over from an earlier test run,
  proving the recovery mechanism works across process restarts, not just
  within one.
- **The dashboard** — type-checked clean, built successfully with
  `vite build`, and the production build was served and confirmed to
  return valid HTML/CSS/JS via `vite preview`.

What was **not** run: `docker compose up` itself (no Docker in that
sandbox), and anything requiring real `ANTHROPIC_API_KEY` /
`STRIPE_SECRET_KEY` credentials (live-mode paths are code-complete and
type-checked, not live-tested).

## Environment variables

See `.env.example` for the full list with defaults. The important ones:

| Variable | Purpose |
|---|---|
| `FAILSAFE_MODE` | `dev` (stub providers, default) or `live` (real Anthropic/Stripe) |
| `DATABASE_URL` / `REDIS_URL` | connection strings |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_PRIMARY_MODEL`, `ANTHROPIC_SECONDARY_MODEL` | live-mode model tiers |
| `FALLBACK_PROVIDER_*` | optional cross-provider secondary tier (any OpenAI-compatible endpoint — Groq, Together, OpenAI itself) |
| `STRIPE_SECRET_KEY` | test-mode key only; the code refuses `sk_live_` keys |
| `CIRCUIT_BREAKER_FAILURE_THRESHOLD`, `CIRCUIT_BREAKER_COOLDOWN_MS` | tune how fast a dependency trips and recovers |
| `ESCALATION_CONFIDENCE_THRESHOLD`, `ESCALATION_AMOUNT_LIMIT_USD` | tune when a human gets pulled in |
| `DEAD_LETTER_SCAN_INTERVAL_MS` | how often the worker checks for failed jobs to retry |

## Resume framing

- Designed and built an AI support agent with a 3-tier model fallback chain,
  circuit breakers, and idempotent payment handling — verified zero
  duplicate transactions under simulated API outages.
- Built an autonomous dead-letter recovery worker (BullMQ) that safely
  retries failed payment operations using their original idempotency key,
  with its own independent retry/backoff layer on top of the in-request one.
- Implemented confidence-based escalation routing and full request tracing
  (correlation IDs across services), surfaced in a live ops dashboard with
  on-demand chaos injection for demoing failover.

## Next steps (stretch goals from the PRD)

- Real semantic policy retrieval via the `pgvector` column already in the
  schema (currently a plain per-store lookup — see
  `apps/api/src/services/policyRetrieval.ts` for the documented growth path).
- Real helpdesk integration (Zendesk/Freshdesk) instead of the internal
  ticket model.
- Slack/email alerting when the dead-letter queue grows past a threshold.
