# FailSafe AI — Product Requirements Document
**Autonomous Customer Support Agent, Built for Reliability First**

Version 1.0 · Draft for build planning

---

## 1. Executive Summary

FailSafe AI is a customer support agent that handles refund requests, policy lookups, and payment operations through natural conversation — but the product isn't really "a chatbot." The product is the layer *around* the chatbot: retries, fallback models, timeouts, circuit breakers, confidence-based human escalation, and full observability.

Most AI-agent demos optimize for "does it answer well." FailSafe AI optimizes for "does it *fail* well" — and that's the pitch, both as a working SaaS-shaped tool and as a portfolio piece that demonstrates production-engineering maturity most student projects skip entirely.

**One-line pitch:** *"An AI support agent that assumes every API call, every model, and every network hop will eventually fail — and stays correct anyway."*

---

## 2. Problem & Motivation

- AI demos are usually judged on model output quality. In production, the failure modes that actually cause outages are boring: a timeout, a rate limit, a flaky third-party API, a model that hallucinates a refund policy.
- Payment operations (refunds) are unforgiving of bugs — a duplicate refund or a silently dropped request is a real financial/trust problem, not just a UX glitch.
- Support teams don't want a bot that's "smart" 95% of the time and catastrophically wrong 5% of the time with no way to catch it. They want a bot that *knows when it doesn't know* and hands off cleanly.
- **Key learning goal (yours):** building the reliability scaffolding — retry logic, fallback chains, circuit breakers, escalation thresholds, tracing — is a distinct and highly hireable skill set, separate from prompt engineering.

---

## 3. Goals & Non-Goals

**Goals**
1. Handle a realistic support scenario end-to-end: customer chats in → policy is looked up → refund is decided → Stripe is called → resolution is confirmed or escalated.
2. Make every failure mode *visible and handled*: model timeout, model error, Stripe API error, ambiguous/low-confidence intent, duplicate request.
3. Produce a demo-able system with a working dashboard showing live retries, fallback triggers, and escalations — this is your interview centerpiece.
4. Ship something a small e-commerce shop could plausibly self-host.

**Non-Goals (explicitly out of scope for v1)**
- Multi-language support.
- Voice/phone channel.
- Real (live-mode) payment processing — Stripe **test mode only**, always.
- Fine-tuning your own model — v1 uses prompting + retrieval, not training.
- Enterprise SSO / multi-tenant billing.

---

## 4. Users & Core Use Case

**Primary user:** an e-commerce store owner who wants refund/policy questions handled automatically, with human review only for the genuinely ambiguous cases.

**Secondary user (in-app):** a support agent (human) who reviews the escalation queue.

**Core flow (v1 scope, deliberately narrow):**
> Customer asks about a refund → agent looks up the store's refund policy → agent checks order/eligibility → agent either (a) approves and issues a Stripe refund, (b) declines with a policy-grounded explanation, or (c) escalates to a human with full context if confidence is low or an API call fails after retries.

Narrowing to **refunds** (rather than "general support") is intentional: it's a bounded, testable, money-touching workflow — the best possible showcase for reliability engineering specifically.

---

## 5. Scope by Phase

| Phase | Scope | Outcome |
|---|---|---|
| **MVP (Weeks 1–4)** | Single channel (web chat widget + REST API), refund + policy-lookup only, 2-tier model fallback, Stripe test mode, basic escalation queue | Working demo, deployable |
| **Phase 2 (Weeks 5–6)** | Observability dashboard, chaos-testing mode, 3-tier fallback, circuit breaker, idempotency keys | "Reliability showcase" — the resume/demo version |
| **Phase 3 (stretch)** | Real helpdesk integration (Zendesk/Freshdesk API), multi-store support, alerting (Slack/email), auto-generated postmortems from logs | Genuine SaaS-viable v2 |

Build MVP → Phase 2 before touching Phase 3. The reliability layer *is* the product; don't let scope creep into "more support topics" before the failure-handling is solid.

---

## 6. System Architecture

```
                         ┌───────────────────────────┐
                         │      Observability        │
                         │  (logs, metrics, traces,   │
                         │   correlation IDs)         │
                         └─────────────▲─────────────┘
                                       │ emits from every box below
        ┌──────────────┐      ┌───────┴────────┐      ┌──────────────────┐
        │   Customer    │───▶ │   API Gateway   │───▶ │   Orchestrator    │
        │  (chat widget)│     │ (Express/Fastify)│     │  (the "brain")    │
        └──────────────┘      └────────────────┘      └─────────┬─────────┘
                                                                  │
                       ┌──────────────────────────────────────────┼───────────────────────────┐
                       ▼                                          ▼                            ▼
              ┌────────────────┐                        ┌──────────────────┐        ┌────────────────────┐
              │  Policy RAG     │                        │  Model Router     │        │  Payment Service    │
              │ (pgvector +     │                        │  Primary → Fallback│        │  (Stripe wrapper,   │
              │  refund policy  │                        │  → Rule-based      │        │  idempotency keys,  │
              │  docs)          │                        │  (circuit breaker)  │        │  retry + backoff)   │
              └────────────────┘                        └──────────────────┘        └────────────────────┘
                                                                  │
                                                                  ▼
                                                    ┌───────────────────────────┐
                                                    │  Confidence Scorer /       │
                                                    │  Escalation Router         │
                                                    └─────────────┬─────────────┘
                                                                  │  low confidence / repeated failure
                                                                  ▼
                                                    ┌───────────────────────────┐
                                                    │  Human Escalation Queue    │
                                                    │  + Agent Dashboard (React) │
                                                    └───────────────────────────┘
```

Every box writes structured logs with a shared `correlation_id` per conversation — this is what makes the observability dashboard possible later.

---

## 7. Core Reliability Patterns (the heart of the project)

This section is what separates FailSafe AI from a normal chatbot project. Implement each one deliberately and be ready to explain the *why*, not just the *what*.

### 7.1 Retry with exponential backoff + jitter
Applies to: every external call (LLM API, Stripe API, policy DB).
```
retry_with_backoff(fn, max_attempts=3, base_ms=200):
  for attempt in 1..max_attempts:
    try: return fn()
    catch e:
      if not is_retryable(e) or attempt == max_attempts: raise
      delay = base_ms * 2^(attempt-1) + random_jitter(0, base_ms)
      sleep(delay)
```
Only retry on **retryable** errors (timeouts, 429, 5xx) — never blindly retry a 400 or a Stripe "card declined."

### 7.2 Circuit breaker
Wrap the model router and the Stripe client. If N consecutive failures occur, "open" the circuit for a cooldown window and short-circuit straight to fallback/escalation instead of hammering a dying dependency. Track state per-dependency: `closed → open → half-open → closed`.

### 7.3 Fallback model chain
Three tiers, not two — this is the "fallback model orchestration" your brief calls for:
1. **Primary:** a fast, cheap model (e.g. Claude Haiku 4.5) for the bulk of routine lookups.
2. **Secondary:** a stronger model (e.g. Claude Sonnet 5) invoked when the primary times out, errors, or returns low-confidence output.
3. **Tertiary (deterministic):** a hard-coded rule-based responder ("I can't process this right now — a human will follow up") — this tier can *never* fail, which is the whole point of having it.

For genuine provider-outage resilience, consider making tier 2 or 3 a **different provider entirely** (e.g. an OpenAI or open-weight model via Groq/Together) rather than just a different Anthropic model — a single-provider outage shouldn't be able to take down the whole system. Always re-verify current model names/availability against the provider's docs before you build, since these change often.

### 7.4 Timeout & deadline budgets
Give the whole conversation turn a total time budget (e.g. 8s). Each internal call gets a slice of that budget, not its own independent timeout — otherwise three sequential 5s timeouts silently turn into a 15s hang for the user.

### 7.5 Idempotency for payment calls
Every refund request carries a client-generated idempotency key, passed straight to Stripe's `Idempotency-Key` header. Store it against the refund record *before* calling Stripe, so a retried request (from your own retry logic or a flaky network) can never double-refund a customer.

### 7.6 Dead-letter queue
Failed jobs (after all retries + fallback + escalation attempts are exhausted) land in a dead-letter table/queue instead of vanishing. This is what you replay/inspect when debugging — and it's a great "look, nothing gets silently dropped" demo moment.

### 7.7 Confidence-based escalation
The model returns a structured response with an explicit `confidence` field (or you derive one from response length/hedging/logprobs if available). Escalate to a human when:
- confidence < threshold, **or**
- the fallback chain bottomed out to the rule-based tier, **or**
- the refund amount exceeds a configurable "requires human sign-off" limit.

### 7.8 Observability
- Structured JSON logs, one line per event, every log carries `correlation_id`, `conversation_id`, `attempt_number`, `latency_ms`.
- A metrics dashboard (even a simple one) tracking: success rate, fallback-tier invocation rate, escalation rate, p50/p95 latency, retry count by dependency.
- This is what turns "I built a chatbot" into "I built an observable, self-healing system" in an interview.

---

## 8. Recommended Tech Stack

Leaning on stacks you already know well (from AgentFlow and ReviewShield) so you spend your time on the reliability logic, not learning new frameworks:

| Layer | Recommendation | Why |
|---|---|---|
| Backend / API | Node.js + Express (or Fastify) + TypeScript | You've already built this in ReviewShield |
| Job queue / retries | BullMQ + Redis | You already have hands-on BullMQ experience from AgentFlow |
| Database | PostgreSQL + Prisma | Same as AgentFlow — reuse your schema/migration habits |
| Policy retrieval | pgvector extension on the same Postgres instance | Avoids standing up a separate vector DB for v1 |
| LLM orchestration | Anthropic SDK (primary + secondary tiers) | You're already comfortable with this from AgentFlow |
| Payments | Stripe API, **test mode**, Node SDK | Refund + idempotency keys built in |
| Frontend (chat widget + admin dashboard) | React + TypeScript + Tailwind + ShadCN UI | Matches your ReviewShield frontend stack |
| Observability | Structured logging (pino) + a lightweight custom metrics dashboard (Recharts), or Grafana + Prometheus if you want the "real" version | Start custom, upgrade to Grafana once the basics work |
| Deployment | Docker Compose locally, Render/Railway for hosting | Same pattern as AgentFlow |

---

## 9. Data Model (core entities)

| Entity | Key fields |
|---|---|
| `Conversation` | id, customer_ref, channel, status, correlation_id, created_at |
| `Message` | id, conversation_id, role, content, model_used, confidence, latency_ms |
| `RefundRequest` | id, conversation_id, order_id, amount, status, idempotency_key, stripe_refund_id |
| `EscalationTicket` | id, conversation_id, reason, priority, assigned_agent, resolved_at |
| `ModelCallLog` | id, conversation_id, tier (primary/secondary/rule-based), attempt_number, success, error_code, latency_ms |
| `PolicyDocument` | id, store_id, title, content, embedding, version |
| `DeadLetterJob` | id, job_type, payload, failure_reason, retry_count, created_at |

---

## 10. API Design (v1)

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/chat` | POST | Send a customer message, get agent response |
| `/api/refunds/:id` | GET | Check refund status |
| `/api/escalations` | GET | List open escalations (dashboard) |
| `/api/escalations/:id/resolve` | POST | Human agent resolves a ticket |
| `/api/policies` | POST/GET | CRUD for refund policy documents |
| `/api/health` | GET | Liveness/readiness probe |
| `/api/metrics` | GET | Prometheus-style metrics endpoint |
| `/api/chaos/:mode` | POST | (dev only) force a dependency to fail, for demoing resilience |

---

## 11. Build Plan (6 weeks, solo)

| Week | Focus | Deliverable |
|---|---|---|
| 1 | Scaffolding, schema, single-model happy-path chat | Chat endpoint answers policy questions with one LLM call |
| 2 | Fallback chain + retry/backoff + circuit breaker | Same endpoint survives a forced primary-model failure |
| 3 | Stripe test-mode integration + idempotency keys | Refund flow works end-to-end, safe against duplicate calls |
| 4 | Confidence scoring + escalation queue + agent dashboard | Low-confidence cases visibly route to a human queue |
| 5 | Observability: structured logs, correlation IDs, metrics dashboard | Live dashboard showing retries/fallbacks/escalations |
| 6 | Chaos-testing mode, polish, deployment, demo script, README | Deployed, demo-ready, documented |

**Definition of done for the demo:** you can flip a "kill the primary model" switch live, and the audience watches the system fall back, log it, and keep answering correctly — without the customer noticing anything went wrong.

---

## 12. Success Metrics

- **Reliability:** >99% of conversations reach a resolved or correctly-escalated state (no silent drops).
- **Fallback efficacy:** system stays correct even with primary model or Stripe forcibly failing in chaos mode.
- **Escalation precision:** low-confidence cases are escalated; you're not escalating everything (defeats the purpose) or nothing (defeats safety).
- **Latency:** p95 turn latency under your chosen budget (e.g. 6s) even when a fallback tier is triggered.
- **Zero duplicate refunds** under repeated/retried requests — this is the one metric that must never fail.

---

## 13. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| LLM hallucinates refund policy | Ground every policy answer in retrieved policy text (RAG), never let the model invent terms |
| Duplicate refund from retry | Idempotency keys, stored before the Stripe call is made |
| Escalation threshold miscalibrated | Log every confidence score even when not escalating, so you can tune the threshold from real data |
| LLM API costs during heavy testing | Cache repeated identical policy lookups; use the cheapest model tier for dev/testing |
| Scope creep into "more support topics" | Lock v1 to refunds + policy lookup only; resist adding features before reliability is solid |

---

## 14. Security & Compliance Notes

- Stripe: **test mode only**, test API keys, never touch live-mode keys in this project.
- Never store raw card data — Stripe handles that; you only ever store `stripe_refund_id` / `payment_intent_id` references.
- Rate-limit the public chat endpoint to avoid cost blowouts from abuse.
- Redact customer PII from logs before they hit the observability dashboard.

---

## 15. Deployment

- `docker-compose.yml` bundling: API, Postgres, Redis, and (optionally) Grafana/Prometheus — same pattern you used for AgentFlow.
- Frontend on Vercel, backend + worker on Render or Railway.
- GitHub Actions: lint + type-check + test on push; deploy on merge to `main`.

---

## 16. Suggested Repo Structure

```
failsafe-ai/
├── apps/
│   ├── api/               # Express/Fastify backend
│   ├── worker/            # BullMQ workers (retries, refund jobs)
│   └── dashboard/         # React admin + chat widget
├── packages/
│   ├── model-router/      # fallback chain + circuit breaker logic
│   ├── stripe-client/     # idempotent payment wrapper
│   └── observability/     # shared logging/metrics utils
├── prisma/
│   └── schema.prisma
├── docker-compose.yml
└── README.md
```

---

## 17. Resume / Portfolio Framing

Use language that foregrounds the reliability engineering, not just "built an AI chatbot":

- *"Designed and built an AI support agent with a 3-tier model fallback chain, circuit breakers, and idempotent payment handling — achieving zero duplicate transactions under simulated API outages."*
- *"Built a chaos-testing mode that forces dependency failures on demand, used to validate automatic failover and human escalation logic."*
- *"Implemented confidence-based escalation routing and full request tracing (correlation IDs across services), surfaced in a live observability dashboard."*

For interviews: lead with the chaos-mode demo (kill a dependency live, show it recover) — it's a far stronger signal than describing prompt design.

---

## 18. Stretch Goals (Phase 3, after MVP is solid)

- Real helpdesk API integration (Zendesk/Freshdesk) instead of the internal ticket model.
- Slack/email alerting when the dead-letter queue grows past a threshold.
- Auto-generated incident postmortems from logs after a chaos-mode run.
- Multi-store support (policy documents scoped per tenant).

---

**Bottom line:** build the narrow refund/policy flow first, make it boringly correct under normal conditions, then spend the majority of your engineering time on section 7 (retries, fallback, circuit breakers, escalation, observability) — that's the actual product, and it's the part almost nobody else's student project will have.
