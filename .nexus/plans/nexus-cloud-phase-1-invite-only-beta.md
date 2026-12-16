---
nexus_plan: true
id: "nexus-cloud-phase-1-invite-only-beta"
title: "Nexus Cloud phase 1 invite-only beta"
status: "draft"
created: "2026-12-16"
updated: "2026-12-16"
owner: "unassigned"
source: "manual:feature"
type: "feature"
parent: null
estimate: "3w"
phase: "feature-delivery"
tags: ["feature", "nexus-cloud", "hosting", "fly", "supabase", "openrouter"]
---

## Goal
Invited users visit the Nexus Cloud website, sign in, and chat with Nexus in their own isolated harness (a per-user Fly Machine that sleeps when idle and wakes on visit), paid for through a per-user OpenRouter key. Free tier only.

## Why
This is the first step towards selling Nexus as a hosted product like Claude, ChatGPT or Gemini: no install and no API keys for the user. It proves isolation, waking and key provisioning with real users before billing is added (Phase 2).

**Roadmap:** `.nexus/docs/nexus_cloud_roadmap.md` is the source of truth for decisions D1–D15, the architecture, and all phases. Read it first.

## Grilling

**Ask:** Make a hosted Nexus website where invited users sign up, log in and use the Nexus agent in the browser with nothing to install, each in their own isolated per-user harness. Model usage is paid through Nexus; free chat tier first, paid workspace tier in Phase 2.

**Resolved** (full table with rejected alternatives in the roadmap, section 2)
- D1 Tiered product: free chat, paid workspace. D2 Both tiers run in a per-user container; free uses a chat profile.
- D3 Fly.io Machines (microVM + volume per user). D4 Supabase Auth + Postgres.
- D5 Per-user OpenRouter keys via the provisioning API, each with a credit limit. Accepted trade-off: paid users could extract their own key (up to credit they already paid for); free users have no shell.
- D6 superseded by D16–D18: Kola Pay prepaid pass plus top-ups, USD price list with XAF/XOF checkout conversion, idempotent verify-based fulfilment (Phase 2). D7 Next.js gateway plus the existing harness Web UI in hosted mode.
- D8 Hosted profile: no BYOK or onboarding, OpenRouter preconfigured, folder picker limited to `/workspace`, Account/Usage link; the free tier hides shell, file and terminal (enforced in the composition) with an Upgrade prompt.
- D9 Wake screen, target under 5 s. D10 Out of credits: clear error plus Upgrade/Top-up; history kept.
- D11 Idle stop by the gateway: free 5 min, Pro 15 min. [ASSUMED] Idle = no browser connection AND no running turn, subagent or goal round.
- D12 Free volumes inactive 15 days get an email, then are deleted 5 days later (Phase 3 job). D13 Account deletion within 24 h.
- D14 Phased release; this plan is Phase 1.
- [ASSUMED] D15 The gateway lives in a new `nexus-cloud` repository; hosted-profile changes live in this harness repository.
- [ASSUMED] Provable done = the Phase 1 exit criteria below, each backed by a test or a recorded measurement.

**Out of scope (for Phase 1)**
- Kola Pay payments, paid tier (pass), included credits, top-ups, the Pro workspace (Phase 2).
- Public sign-up, retention and deletion jobs, legal pages, admin dashboard (Phase 3).
- Gateway LLM proxy, BYOK in hosted mode, teams, GitHub connect, Nexus model router.

## Acceptance Criteria
- [ ] An invited user signs in (magic link, Google or GitHub). A non-invited user is refused with a clear message.
- [ ] The first login creates a Fly Machine, a volume and an OpenRouter key; later visits wake the same machine, and conversations persist.
- [ ] The harness runs the `hosted` chat profile: no BYOK pages, no shell, file or terminal tools (verified at the composition level), OpenRouter preconfigured.
- [ ] Machines are reachable only through the gateway's authenticated proxy (HTTP and WebSocket). A cross-user access attempt is refused (automated test).
- [ ] The wake screen shows while the machine starts; 95th-percentile wake time under 5 s is measured.
- [ ] The idle reaper stops free machines after 5 min idle and never during a running turn, subagent or goal round.
- [ ] Per-user spend is visible from key usage; cost per active free user is measured.

## Steps
- [ ] Decide the Phase 1 open questions (domain, free allowance, machine size and region, OpenRouter monthly reset support) and record them in the roadmap
- [ ] Harness: `hosted` composition and patch (hide BYOK and onboarding, OpenRouter from environment, `/workspace` picker, Account/Usage link)
- [ ] Harness: `chat` variant without shell, file and terminal tools, plus Upgrade placeholder; composition-level test
- [ ] Harness: busy-status and health endpoints for the idle reaper
- [ ] Container image (Dockerfile) for the hosted profile, plus a local smoke test
- [ ] Gateway repo `nexus-cloud`: Next.js + Supabase Auth + invite allowlist + landing, login and account pages
- [ ] Gateway: Fly Machines orchestrator (create, start, stop; volume; secrets) + OpenRouter key provisioning
- [ ] Gateway: authenticated HTTP + WebSocket reverse proxy and wake screen
- [ ] Gateway: idle reaper (5 min free) using the busy status
- [ ] Isolation tests (cross-user, public reachability), wake-time measurement, cost measurement
- [ ] Beta rollout to 10+ invited users; record findings in the roadmap change log

## Notes
- (none yet)

## Evidence
- (to be filled)
