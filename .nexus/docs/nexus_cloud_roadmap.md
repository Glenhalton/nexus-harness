---
nexus_doc: true
id: "nexus_cloud_roadmap"
title: "Nexus Cloud — Hosted Product Roadmap"
status: populated
confidence: medium
last_updated: "2026-12-16"
---

# Nexus Cloud: Hosted Product Roadmap

> **Read this first** whenever you work on the hosted product. It is the map: what we decided, why, and which phase we are in. Each phase is delivered through its own NEXUS plan in `.nexus/plans/`; this document is updated when a phase starts, changes or finishes.

**Current phase:** Phase 1, the invite-only beta. Status: not started. Plan: `nexus-cloud-phase-1-invite-only-beta`.

---

## 1. What we are building

A website where anyone can **visit, sign up, log in and use the Nexus agent in the browser**, the way people use Claude, ChatGPT or Gemini, with nothing to install and no API keys of their own. Model usage is paid for through Nexus. We present the 300+ models available through Nexus as part of the product; we are not selling bring-your-own-key (BYOK).

Two tiers:

| Tier | Gets | Price |
|---|---|---|
| **Free** | Chat with Nexus (model choice, web search, attachments) in their own private harness, in chat mode: no shell, files or terminal. Small monthly model allowance. | $0 |
| **Pro (paid)** | Everything in Free, plus a private cloud **workspace**: the full agent with files, shell, terminal, NEXUS projects, plans, the brain and subagents. Included model credits each period, plus optional top-ups. | Prepaid pass (1, 3 or 12 months), **priced in USD**; mobile money is charged in XAF/XOF at checkout conversion. Via Kola Pay; amounts to be set |

---

## 2. Decisions (grilling record, 2026-12-16)

| # | Decision | Chosen | Rejected and why |
|---|---|---|---|
| D1 | Product shape | **Tiered**: free chat, paid workspace | Chat-only drops the harness's edge; workspace-only has no free funnel |
| D2 | Free tier runtime | **Same per-user container**, started with a chat profile | A separate shared chat service would be a second product, and conversations would not carry over on upgrade |
| D3 | Hosting | **Fly.io Machines**: one Firecracker microVM and volume per user | Agent-sandbox vendors offer weaker persistence and are smaller vendors; Kubernetes is too much operations work for the team |
| D4 | Auth and database | **Supabase Auth + Postgres** | Clerk costs more per user and needs a separate database; self-hosted auth means owning security-sensitive code |
| D5 | Model payment and metering | **Per-user OpenRouter keys** created through OpenRouter's provisioning API, each with a credit limit | A gateway LLM proxy gives more control, but it is more to build. *Accepted trade-off:* a paid user with shell access could extract their key and spend its remaining limit outside Nexus, which is credit they already paid for. Free users have no shell, so their key is not exposed. Per-tier model restrictions cannot be enforced at the key level. |
| D6 | Pricing model | ~~Subscription with included credits, plus top-ups (Stripe)~~, **superseded by D16 and D17 on 2026-12-16** | Prepaid-only revenue is spiky; a flat fair-use plan lets heavy users cost more than they pay |
| D7 | Frontend | **Next.js gateway** (landing, auth, pricing, billing, account) **+ the existing harness Web UI** served from each user's container in a hosted mode | A new chat UI would duplicate a mature UI |
| D8 | Hosted UI changes | **Hosted profile**: hide Settings → Models (BYOK) and API-key onboarding; OpenRouter route preconfigured with the user's key; folder picker limited to `/workspace` plus "New project"; Account/Usage linking to the gateway. The free tier hides shell, file and terminal panels behind "Upgrade to unlock your workspace". | Allowing BYOK in hosted mode, which we are not selling yet |
| D9 | Waking | Branded "Waking your workspace…" screen while the machine starts (target under 5 s) | — |
| D10 | Out of credits | The turn fails with an "Out of credits" message plus Upgrade/Top-up buttons; history is kept | — |
| D11 | Idle stop | **Free: 5 min, Pro: 15 min.** The gateway stops machines through the Fly Machines API (Fly's own auto-stop has no per-tier timeout). [ASSUMED] *Idle* means no open browser connection **and** no running turn, subagent or goal round. | — |
| D12 | Free retention | A free volume inactive for **15 days** gets an email, then is deleted **5 days later** | — |
| D13 | Account deletion | Machine, volume, OpenRouter key and Supabase user are deleted within 24 h; payment records and receipts are kept as the law requires | — |
| D14 | Release approach | **Phased**, starting with an invite-only beta (below) | Shipping everything at once is the longest path to feedback and the highest risk |
| D16 | Payment provider and Pro billing | **Kola Pay** (card payments via Stripe, plus mobile money in XAF and XOF across most of Africa), using its 3 endpoints: *initialize payment*, *verify payment*, *get transaction*. Because these are one-off payments, Pro is a **prepaid pass** (1, 3 or 12 months; longer passes discounted) **plus optional credit top-ups**. A verified pass sets `pro_until` and raises the user's OpenRouter key limit by the included credits; a top-up only raises the limit. Renewal reminders go out at 7 days and 1 day before expiry (email and in-app banner, with a Renew button). On expiry the user drops to the free chat tier, and workspace data is kept for the retention window. | Stripe subscriptions: no African mobile money. Credit packs only: no recurring plan to sell. |
| D17 | Currency to credit (revised 2026-12-16) | **All prices are set in USD**, one price list everywhere, so users never compare or calculate across currencies, and each product grants a fixed USD credit. Card payments are charged in USD as-is. For mobile money, checkout **converts the USD price to XAF or XOF at the current rate**, shows "$X ≈ N XAF" before payment, and charges that amount. Only the EUR/USD rate is needed, because XAF and XOF are both pegged at 655.957 per EUR. [ASSUMED] The quoted local amount is locked for 15 min; a small configurable conversion margin covers payment-side FX costs; the rate source is cached hourly, and checkout refuses mobile-money payment if no fresh rate is available. | A fixed XAF/XOF price list with an internal rate (previous D17): prices would differ by currency and need monthly reviews. Live FX for credits: the credit granted would vary. |
| D18 | [ASSUMED, to confirm against the Kola Pay DTOs] Payment fulfilment | Each payment row is keyed by our own reference. Fulfilment is **idempotent**: credit and pass are granted once, only after *verify* reports success. Pending payments (e.g. mobile money awaiting phone confirmation) are verified on the return redirect, then polled every 1 min for up to 30 min, with a daily reconciliation through *get transaction*. Failed or abandoned payments grant nothing. If Kola Pay offers a callback/webhook, it triggers *verify* (never trusted on its own). | — |
| D15 | [ASSUMED] Code location | The gateway is a **new repository** (`nexus-cloud`, Next.js). Hosted-profile changes to the harness live **in this repository**. | — |

---

## 3. Architecture

```
                         ┌──────────────────────────────────────────────┐
 Browser ──HTTPS──▶      │  Nexus Cloud gateway (Next.js, on Fly)        │
                         │  • landing, pricing, sign-up/login (Supabase) │
                         │  • account, billing (Kola Pay), usage         │
                         │  • machine orchestrator (Fly Machines API)    │
                         │  • OpenRouter key provisioning per user       │
                         │  • idle reaper + retention jobs               │
                         │  • authenticated reverse proxy (HTTP + WS)    │
                         └───────────────┬──────────────────────────────┘
                                         │ private network (Fly 6PN)
                                         ▼
                 ┌────────────────────────────────────────────┐
                 │  Per-user Fly Machine (microVM)              │
                 │  • stock Nexus Harness, `hosted` profile     │
                 │    (chat profile for free, full for Pro)     │
                 │  • volume: ~/.dsh (sessions, settings)       │
                 │           + /workspace (Pro projects)        │
                 │  • OpenRouter route with the user's own key  │
                 └───────────────┬────────────────────────────┘
                                 ▼
                           OpenRouter (300+ models)
```

**Data the gateway owns (Supabase Postgres):** `users` (Supabase auth), `accounts` (tier, `pro_until`, currency, status), `payments` (our reference, Kola Pay transaction id, product, amount, currency, method, status, `fulfilled_at`), `price_list` (product → USD price, included USD credit), `fx_quotes` (USD amount, currency, rate, local amount, expires_at; referenced by the payment), `machines` (user → Fly machine id, volume id, region, state, last_active_at), `openrouter_keys` (user → key hash/id, limit, never the raw key after hand-off), `usage_snapshots` (pulled from OpenRouter key usage), `invites` (Phase 1 allowlist), `retention_events`.

**Security invariants**
- The harness web server has no auth of its own. **Machines are never exposed publicly**; only the gateway reaches them, over Fly's private network, after checking the Supabase session and that the user owns the machine.
- Each user's key is injected as a Fly machine secret or environment variable at creation and is never returned to the browser by the gateway.
- The free tier's chat profile does not mount the shell, file or terminal tools: enforced in the harness composition, not just hidden in the UI.

---

## 4. Phases

### Phase 1: Invite-only beta (free tier only)

**Goal:** real invited users sign in at the website and chat with Nexus in their own isolated, sleeping/waking harness. Proves the hard part (isolation, waking, keys) before money is involved.

Workstreams:
1. **Harness: hosted profile** (this repository). A `hosted` composition and patch that:
   - hides BYOK and onboarding;
   - preconfigures the OpenRouter route from the environment (key, plus Model Preferences defaults);
   - limits the folder picker to `/workspace`;
   - adds a `chat` variant without shell, file or terminal tools, with an Upgrade placeholder;
   - adds an Account/Usage link back to the gateway;
   - exposes a lightweight **status endpoint** (`busy`: an active turn, subagent or goal round) for the idle reaper, plus a health check.
2. **Container image**: a Dockerfile running the harness `hosted` profile on `0.0.0.0` inside the private network, with the volume mounted at `~/.dsh`.
3. **Gateway (new `nexus-cloud` repository)**:
   - Next.js app with Supabase Auth (magic link, Google, GitHub) and an invite allowlist;
   - landing, login and account pages;
   - orchestrator that creates a machine, volume and key on first login and starts the machine on each visit;
   - authenticated reverse proxy for HTTP and WebSocket;
   - "Waking your workspace…" screen.
4. **OpenRouter provisioning**: create a per-user key with the free monthly limit, using a monthly reset if the provisioning API supports it (otherwise a gateway cron resets it); store only its id and hash.
5. **Idle reaper**: stop free machines after 5 min idle (per D11).
6. **Observability**: gateway logs, machine lifecycle events, and per-user cost from key usage.

**Exit criteria:**
- 10+ invited users using the beta for a week;
- cross-user isolation tested (a user cannot reach another user's machine or the gateway's internals);
- 95th-percentile wake time under 5 s;
- the idle reaper verifiably stopping machines;
- cost per active free user measured.

### Phase 2: Paid tier (Pro)

**Goal:** users can pay (card or mobile money) and unlock their workspace.

1. Kola Pay integration (D16, D18): a typed client for initialize, verify and get transaction, built from the Kola Pay DTOs; checkout pages for passes and top-ups; return-redirect verification, the pending-payment poller and daily reconciliation; idempotent fulfilment.
2. USD price list and a checkout currency converter (D17): EUR/USD rate source with an hourly cache, XAF/XOF quote with a 15-min lock, and the conversion margin; set in config with an admin view; receipts we generate (shown on the billing page and emailed).
3. Pass lifecycle: `pro_until` extension (passes stack), included credits added to the key limit, top-ups, renewal reminders at 7 days and 1 day, and expiry back to the free tier.
3. Tier switch: an upgrade restarts the machine with the full hosted profile and mounts `/workspace`; a downgrade returns it to the chat profile and keeps the data for the retention window.
4. Out-of-credits UX (D10, with Top-up and Renew buttons) and a billing/usage page (pass expiry, credits left, spend by model, payment history).
5. Idle stop at 15 min for Pro.

**Exit criteria:**
- the full payment loop works for card and mobile money (XAF and XOF) in the Kola Pay test environment, then live;
- a payment can never grant credit twice (duplicate verify/poll test), and pending, failed and abandoned payments grant nothing;
- upgrade and downgrade keep conversations;
- no machine runs without a valid tier.

### Phase 3: Public launch

1. Public sign-up (remove the allowlist) plus abuse controls (rate limits, email verification, disposable-email blocking).
2. Retention jobs: a free-volume inactivity email at 15 days and deletion 5 days later (D12); account deletion within 24 h (D13).
3. Legal: Terms of Service, Privacy Policy, refund policy, licence review of `@anthropic-ai/claude-agent-sdk` for commercial hosted use, and OpenRouter terms for resale.
4. Admin dashboard: users, machines, spend, margins.
5. Status page and incident runbook.

**Exit criteria:** public sign-up is open, retention and deletion jobs are verified, and the legal pages are live.

### Later (not scheduled)

- Nexus model router ("smart Auto").
- Teams and organisations with shared workspaces.
- GitHub connect (clone repositories into the workspace).
- A gateway LLM proxy (revisit D5 if key extraction or per-tier model limits become a problem).
- Hiding BYOK behind a flag in the self-hosted product; BYOK as a paid option.

---

## 5. Open questions (decide before the phase that needs them)

| Question | Needed by |
|---|---|
| Domain and subdomain layout (e.g. `nexus.glenhalton.com` and `app.`) | Phase 1 |
| Free monthly model allowance in USD | Phase 1 |
| Machine size and Fly regions to start in (cost per user) | Phase 1 |
| Does OpenRouter's provisioning API support a monthly limit reset? (verify against current docs) | Phase 1 |
| Pro pass prices (1/3/12 months) in USD, included credit, top-up pack sizes, conversion margin, FX rate source | Phase 2 |
| **Kola Pay DTOs** (request/response shapes, statuses, reference fields, test environment, callback/webhook availability) | Phase 2 (sent by the user) |
| Refunds: Kola Pay has no refund endpoint. Manual process and policy? | Phase 3 |
| Does a paid pass work like an invoice (do we need tax/VAT on receipts per country)? | Phase 3 |
| Pro workspace volume size and limits | Phase 2 |

## 6. Risks

- **Cost per free user.** Volumes cost money even while asleep, which is why retention is strict (D12). Track it from Phase 1 onwards.
- **Key extraction by paid users** (D5): accepted. Reconsider a gateway proxy if it is abused.
- **Upstream merges.** Keep hosted-profile changes in composition and config wherever possible, not edits to upstream packages.
- **Long-running agent work vs. idle stop.** Mitigated by the busy-status definition (D11).
- **Legal**: third-party licence terms for commercial hosting must be confirmed before the public launch.

## 7. Change log

- 2026-12-16: Created from the grilling session (D1–D15). Phase 1 plan opened.
- 2026-12-16: Payments moved from Stripe to **Kola Pay** (card via Stripe, plus mobile money in XAF and XOF). D6 superseded by D16 (prepaid pass plus top-ups), D17 (fixed price list, internal USD rate) and D18 (idempotent verify-based fulfilment, assumed until the DTOs arrive). Phase 2 rewritten accordingly.
- 2026-12-16: D17 revised: prices are set in USD everywhere; mobile money converts to XAF/XOF at checkout with a locked quote; cards are charged in USD.
