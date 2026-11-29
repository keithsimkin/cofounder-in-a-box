# Cofounder in a Box — Hacksgiving 2026 Build Plan

**Status:** Research and plan only. No code, no sign-ups, no connector setup in this document's scope.

**Working name / tagline:** Cofounder in a Box — a solo founder's whole team, living on a Fly.io Sprite.

**Draft submission description (1–2 sentences):** Cofounder in a Box is a personal founder agent that lives on a Fly.io Sprite, watches a product through PostHog and Stripe, files Linear issues for real problems, opens fix PRs on GitHub, and delivers a daily briefing of MRR, run rate, what broke, what it fixed, and what still needs your approval. It drafts the newsletter and investor update too — and it never merges or sends without you.

**Deadline:** Submissions close *before midnight PST on Sunday, November 29, 2026*. In late November the US is on PST (UTC−8), so that is **11:00 AM Monday, November 30, 2026, Africa/Kampala (UTC+3)**. Winners are announced Tuesday, December 1 by email. As of ~3:10 PM Saturday, November 28, Africa/Kampala, about 44 hours of wall-clock time remain (~40 hours of build time if you sleep).

**Official rules page:** https://fly.io/hacksgiving/

---

## 1. What a Sprite is (official facts)

Sources: [Sprites Overview](https://docs.fly.io/sprites), [Quickstart](https://docs.fly.io/sprites/quickstart), [Lifecycle and Persistence](https://docs.fly.io/sprites/concepts/lifecycle), [Working with Sprites](https://docs.fly.io/sprites/working-with-sprites), [fly.io/sprites](https://fly.io/sprites/), [sprites.dev install script](https://sprites.dev/install.sh). `https://docs.sprites.dev` serves the same overview as `https://docs.fly.io/sprites` (confirmed by fetching both).

A **Sprite** is a persistent, hardware-isolated Linux microVM on Fly.io, built for AI agents, dev environments, and untrusted code. It is a real computer, not a serverless function: full ext4 disk, install any tools, billed by the second, **compute is free while idle**.

| Fact | Detail | Source |
| --- | --- | --- |
| Isolation | Dedicated hardware-isolated microVM | [Overview](https://docs.fly.io/sprites) |
| Filesystem | Persistent ext4; writes hit NVMe, durable copy in object storage | [Lifecycle](https://docs.fly.io/sprites/concepts/lifecycle) |
| Capacity | 8 vCPUs; memory is platform-managed and can autoscale under pressure (no published fixed RAM figure); **100 GB** storage ceiling, billed on bytes used | [Lifecycle](https://docs.fly.io/sprites/concepts/lifecycle) |
| Idle | After ~30 seconds with no activity, the Sprite goes **warm** (VM suspended, memory frozen, compute billing stops, wake in 100–500ms). If it stays idle long enough it goes **cold** (in-memory state dropped, wake in 1–2s). You cannot choose or observe the warm→cold transition directly. | [Lifecycle](https://docs.fly.io/sprites/concepts/lifecycle) |
| What persists across pause | Files, packages, git repos, on-disk databases, network/URL config | [Lifecycle](https://docs.fly.io/sprites/concepts/lifecycle), [Working with Sprites](https://docs.fly.io/sprites/working-with-sprites) |
| What does **not** persist | Running processes (after a **cold** wake), in-memory state, open TCP connections (dropped on **warm or cold**) | [Lifecycle](https://docs.fly.io/sprites/concepts/lifecycle) |
| URL | Every Sprite gets `https://<name>-<orgId>.sprites.app` (org ID is a generated identifier; `sprite info` prints the exact URL). Traffic routes to port **8080** by default. Private (`url-auth sprite`) by default; `sprite config update --url-auth public` opens it. | [Networking](https://docs.fly.io/sprites/concepts/networking), [Quickstart](https://docs.fly.io/sprites/quickstart) |
| OS | [Working with Sprites](https://docs.fly.io/sprites/working-with-sprites) says **Ubuntu 25.10**. A [maintenance page](https://docs.fly.io/sprites/sprite-maintenance) also discusses upgrading older Sprites to Ubuntu 26.04. Confirm the image of a newly created Sprite with `sprite exec -- lsb_release -a` rather than assuming either number. | cited pages |

### 1.1 CLI, API, and creating a Sprite

Install (macOS/Linux):

```bash
curl -fsSL https://sprites.dev/install.sh | sh   # docs quickstart
# marketing page also shows: curl https://sprites.dev/install.sh | bash
sprite login          # Fly.io browser OAuth
sprite create cofounder
sprite use cofounder
sprite info           # URL + auth setting
sprite exec -- echo hello
sprite console
```

Sources: [Quickstart](https://docs.fly.io/sprites/quickstart), [CLI commands](https://docs.fly.io/sprites/cli/commands), [agent-ready](https://fly.io/sprites/agent-ready.md).

Programmatic control:

- REST API at `https://api.sprites.dev` (create, exec, services, connectors). Auth: bearer token (`SPRITES_TOKEN` / `SPRITE_TOKEN` — both names appear in official examples).
- SDKs: JavaScript [`@fly/sprites`](https://www.npmjs.com/package/@fly/sprites), Go [`github.com/superfly/sprites-go`](https://github.com/superfly/sprites-go), Python `sprites-py`, Elixir `superfly/sprites-ex`.
- Docs GitHub: [superfly/sprites-docs](https://github.com/superfly/sprites-docs). A public source repo for the CLI itself was not found under `superfly`; the CLI is distributed as prebuilt binaries from sprites.dev.

### 1.2 Checkpoints

Source: [Checkpoints](https://docs.fly.io/sprites/concepts/checkpoints) (prefer this over a conflicting sentence in *Working with Sprites*).

- `sprite checkpoint create --comment "..."` snapshots the **writable filesystem overlay** (files, packages, on-disk DBs). It does **not** capture running processes, memory, or open connections.
- Restore with `sprite restore v1` (destructive; checkpoint first). Inside the Sprite: `sprite-env checkpoints create|list|restore`.
- Copy-on-write, billed for blocks kept. Platform also takes automatic `auto-` checkpoints. Last five are mounted read-only at `/.sprite/checkpoints/`.
- Use before the agent tries a risky fix in the cloned demo repo, and after a known-good environment setup.

*Note:* [Working with Sprites](https://docs.fly.io/sprites/working-with-sprites) has a bullet that says checkpoints capture running processes; the dedicated Checkpoints page explicitly says they do not. Treat the dedicated page as authoritative.

### 1.3 Long-lived processes and schedules

There is **no built-in cron or self-wake**. A hibernating Sprite is fully off and cannot wake itself. Confirmed by Fly staff (@samwarmuth) on [community: Sprite Cron / Scheduled wakeup?](https://community.fly.io/t/sprite-cron-scheduled-wakeup/26829) (Jan 2026): use an external “hosted cron / HTTP scheduler,” or one always-on Sprite, to HTTP-ping a sleeping Sprite that has a listening Service. Authenticate the ping.

Three official runtime primitives ([Services](https://docs.fly.io/sprites/concepts/services), [Keeping a Sprite Running](https://docs.fly.io/sprites/keeping-sprites-running)):

| Primitive | Survives cold boot? | Keeps Sprite active (billing)? | Use for |
| --- | --- | --- | --- |
| **Service** (`sprite-env services create`) | Yes — restarted on boot/crash/cold wake | Only while handling traffic | HTTP server, agent daemon definition |
| **Session** (`sprite exec` / `console`) | No | Yes, while producing output | Interactive work, debugging |
| **Task** (hold on `/.sprite/api.sock`, max 1 hour, refreshable) | No — it is a hold, not a process | Yes, until it expires | Keep the VM up while a coding agent or worker finishes |

Recommended pattern (from the Services docs): a Service launches the agent at boot; the agent registers a Task (heartbeat, e.g. 5-minute expiry refreshed every minute) while it works; the Task expires when work is done; the Sprite pauses until the next HTTP tick or webhook.

Only **one** Service may own `--http-port`. A quiet Service does not hold the Sprite awake.

### 1.4 Pricing and Free plan

Sources: [Free plan](https://docs.fly.io/about/free-plan), [fly.io/sprites pricing](https://fly.io/sprites/), [Hacksgiving page](https://fly.io/hacksgiving/) (“hackathon compute is on us with Fly’s new Free plan”).

- New accounts start on the **Free plan**: **$1** one-time credit, no card, expires in **7 days**. Add a card: **$5 of usage every month**, still on Free, same limits. Adding a card is *not* an upgrade to Pay As You Go.
- **New Free organizations with a card also get a $30 Sprites credit**, used before the $5 ([Free plan](https://docs.fly.io/about/free-plan)). Eligibility notes on [Sprites for AI agents](https://fly.io/learn/sprites-for-ai-agents/): each user can grant one trial credit, each org can receive at most one. Confirm in the dashboard at signup; do not assume an existing account still has it.
- Free plan limits (with or without a card): **1 member**, **up to 3 Sprites**, up to 3 Machines (no performance Machines), volumes up to 5GB, community support.
- **If the $5 is used up, the org moves to Pay As You Go automatically and the whole month is billed at standard rates from the first cent.** Watch billing.
- Sprite compute rates (billable only while **running**; warm and cold compute are free):

  | Resource | Rate |
  | --- | --- |
  | CPU | $0.0385 / CPU-hour |
  | Memory | $0.021875 / GB-hour |
  | Hot storage (awake) | $0.000683 / GB-hour (≈ $0.50 / GB-month) |
  | Cold storage | $0.000027 / GB-hour (≈ $0.02 / GB-month) |

- Official examples: a 4-hour coding session ≈ $0.23; a sample web app ≈ $1.05/month. Sprite bandwidth is **not metered today**.
- For this hackathon: add a card so the $5 (and $30 Sprites credit, if eligible) covers a weekend of agent runs, but **do not leave a forgotten Task heartbeat running**, and let the Sprite sleep between ticks.

### 1.5 Preinstalled tools

Two official lists do not fully agree. Confirm on the created Sprite with `which` / `--version`.

- [Hacksgiving](https://fly.io/hacksgiving/): “Every Sprite comes with **Claude Code, Codex, Gemini CLI, Antigravity, Cursor, Pi and Grok** already installed. Bring your own model subscription and start building.”
- [Working with Sprites](https://docs.fly.io/sprites/working-with-sprites): Ubuntu 25.10; languages **Node.js, Python, Go, Ruby, Rust, Elixir, Java, Bun, Deno**; AI/CLI tools listed as **Claude CLI, Gemini CLI, OpenAI Codex, Cursor**; plus Git, curl, wget, vim. It does **not** mention Antigravity, Pi, or Grok on that page.

Also official: every Sprite ships the **`sprite-api-gateway` skill** for Claude Code, Cursor, Codex, and Gemini, so a coding agent inside the Sprite can discover and call connectors in natural language ([Connectors](https://docs.fly.io/sprites/concepts/connectors)). Skill paths: `~/.claude/skills/sprite-api-gateway/` and the Cursor/Codex/Gemini equivalents.

---

## 2. Sprites connectors

Sources: [Connectors concept](https://docs.fly.io/sprites/concepts/connectors), [fly.io/connectors](https://fly.io/connectors/), [Ecosystem catalog](https://fly.io/sprites/ecosystem/), [Changelog: another batch of Sprites connectors](https://fly.io/changelog/another-batch-of-sprites-connectors/), [List connectors API](https://docs.fly.io/sprites/api/connectors/list-connectors).

### 2.1 What they are (and what they are not)

A connector stores a credential **once, in the Fly.org**, encrypted. A Sprite calls a **gateway**; the gateway authenticates the **Sprite’s platform identity**, checks a **deny-by-default** access policy, attaches the secret, and forwards the request. **The Sprite never sees the provider token.**

Three pieces:

1. Credential — OAuth token, bring-your-own API key, or a **managed** provider included in a Sprites plan.
2. Access policy — which Sprites may use it (name prefix, labels, or allow-all) and which provider paths they may hit. A connector with **no policy refuses every Sprite**.
3. Gateway URL:

```
https://api.sprites.dev/v1/gateway/<provider>/<connection_id>/<path>
```

No `Authorization` header from the Sprite. The marketing page shows a shorter example (`https://api.sprites.dev/v1/gateway/github/user/repos`); the concept docs require the `connection_id`. Use the **exact gateway URL printed on the connector’s detail page**.

This is **HTTP through the Sprites API gateway, not MCP** for app integrations. `https://mcp.fly.io` is a different thing: Fly MCP for **managing Sprites and Fly resources** from an IDE/agent on your laptop.

OAuth tokens are refreshed by the platform. Gateway calls **must originate from inside a running Sprite**, not from a laptop or CI (`401` otherwise).

Setup is in the dashboard: Organization → Sprites → Connectors → Add connection, then grant the Sprite access, then test from the Gateway Playground or from inside the Sprite. Agents can discover what they can reach with:

```bash
curl -s https://api.sprites.dev/v1/gateway/list
```

**Custom API** is the official fallback for any token-authenticated HTTP API (base URL, token, header / query / path). The upstream must be publicly reachable; private and loopback addresses are blocked.

**Availability caveat (official):** “Available providers can vary by organization during rollout. Your dashboard shows which connectors you can enable.” Linear, Slack, and other newer connectors may not appear for every org. Confirm in the dashboard on day one.

### 2.2 Catalog (as listed on the ecosystem page, 2026-11-28)

Listed under Connectors on [fly.io/sprites/ecosystem](https://fly.io/sprites/ecosystem/):

Meta (Muse Spark), OpenAI, TypeSafeAI, Anthropic, OpenRouter, Ollama Cloud, **GitHub**, **Slack (User)**, **Slack (Bot)**, Discourse, S3-compatible Object Store, Fly.io Machines, **Custom API**, Steel Browser Tools, Firecrawl, Deepgram, Fireworks, Parasail, Depot build insights, Upstash Redis, Tigris, **AgentMail**, **Resend**, Neon, ElevenLabs, SenseLab, Hugging Face, Blotato, Keenable, LemonSlice, Mnemom, Era, Composio Tools, Supabase Database, Usable, Link Agent Payments, Box, Codex, Apify, Browserbase, Pinecone, Temporal Cloud, Kagi, Gigapipe, DigitalOcean Inference, Echo by Fulcrum, Exa, Linkup, Vocal Bridge, Google Gemini, Nebius Serverless AI Jobs, AssemblyAI (community), Granola (community), **Linear (community)**, Notion (community), Nscale (community), Pushover, **Sentry**, **Stripe**, **Tavily**, ZeroGPU.

The [Nov 2026 changelog](https://fly.io/changelog/another-batch-of-sprites-connectors/) additionally describes community connectors for AssemblyAI, Linear, Sentry US, **Stripe**, and Tavily, plus first-party Apify, Browserbase, Pinecone, and Temporal Cloud.

This list can change. The dashboard is authoritative.

### 2.3 Target services for this project

| Service | Official Sprites connector? | How it authenticates | How the agent uses it | Notes |
| --- | --- | --- | --- | --- |
| **GitHub** | **Yes** (first-party) | OAuth via dashboard consent | `POST/GET https://api.sprites.dev/v1/gateway/github/<conn_id>/...` — repos, issues, PRs. Coding agents also get this via the `sprite-api-gateway` skill. | Access follows the authorizing user’s permissions and granted scopes. [Ecosystem: GitHub](https://fly.io/sprites/ecosystem/) |
| **Linear** | **Yes**, community-maintained | Bring-your-own **personal API key** (Settings → Account → Security & access) | Gateway forwards **`POST /graphql`**. Create issues, comments, link PRs. Prefer the smallest permissions (Create issues + Create comments), restricted to one team. | Availability may vary by org during rollout. Linear rate limit: 2,500 requests / 3,000,000 complexity points per hour per user on standard plans. [Ecosystem: Linear Community](https://fly.io/sprites/ecosystem/), [changelog](https://fly.io/changelog/another-batch-of-sprites-connectors/) |
| **Stripe** | **Yes**, community-maintained | API key (expected: **test-mode** key for the demo) | Gateway for payments, invoices, subscriptions, products, prices, discounts. | Changelog: “Reads payments, invoices, and subscriptions and manages products, prices, and discounts.” The late Stripe section of the ecosystem HTML was truncated in this research pass; confirm allowed paths and auth style on the connector detail page after it is added. [changelog](https://fly.io/changelog/another-batch-of-sprites-connectors/) |
| **Slack** | **Yes** — Slack (User) and Slack (Bot) | OAuth | Post the daily briefing and approval requests to a channel. Prefer **Slack (Bot)** so messages come from a bot, not Keith’s user. | “Availability varies by organization; Slack may not appear yet.” Bot connector does not have the user connector’s search permission. |
| **Email (Gmail)** | **No official Gmail connector found** in the Fly.io catalog (do not confuse with the unrelated product at sprites.ai) | — | Use **Slack** for the briefing if possible. Alternatives: **Resend** (send-only) or **AgentMail** (send + poll inbound). | Resend: only send (single/batch ≤100) and read one email’s status are forwarded. AgentMail: email resources + polling; community report that webhook setup via the connector is blocked ([forum](https://community.fly.io/t/sprites-connector-gaps-agentmail-webhooks-ids-with-attachments-apify-run-sync-ollama-v1-systemone/29187)) — so inbound wake would need an external webhook configured by hand, or polling on a scheduled tick. |
| **PostHog** | **No official PostHog connector found** on fly.io/sprites or the ecosystem catalog (searched 2026-11-28) | — | **Custom API** connector: base URL `https://us.posthog.com` or `https://eu.posthog.com` (match the project region), personal API key as `Authorization: Bearer`, test URL a harmless project/query endpoint. | PostHog query API: personal API key with `query:read` (and write scopes only if needed). See [PostHog personal API keys](https://posthog.com/docs/api/personal-api-keys) and [queries](https://posthog.com/docs/api/queries). Confirm region and exact test URL when the project is created. |
| **OpenRouter** (model for the orchestrator) | **Yes** — BYOK or **managed** (plan credits, availability varies) | API key or provisioned managed connector | OpenAI-compatible chat completions through the gateway, key never on the Sprite. | Recommended so the agent’s planner does not hold a model key. Coding CLIs (Claude Code / Codex / Grok) still need Keith’s own subscription if we use those preinstalled tools for the fix step. |
| **RevenueCat** | **No official connector found** | — | Optional later: Custom API if a mobile app is in scope. **Out of scope for the demo.** | Use Stripe test-mode subscriptions as the revenue source of truth for the video. |
| **App Store Connect / Google Play** | **No official connectors found** | — | Optional later: Custom API or exported reports. **Out of scope for the demo.** | “Downloads” in the demo are a PostHog custom event (and/or a Stripe-paid signup), not live store sales. |

Do **not** paste provider tokens into the Sprite environment. Ask Keith to create connectors in the dashboard and grant the `cofounder` Sprite access.

---

## 3. Recommended architecture

Two Sprites on the Free-plan limit of three:

| Sprite | Role |
| --- | --- |
| **`cofounder`** | The personal agent. HTTP Service + worker. All connectors attached here. |
| **`demo-app`** | A tiny fictional SaaS the agent watches. Public URL. PostHog JS + a Stripe Checkout test-mode subscription. Intentionally breakable. |

The demo app should **not** share the agent’s HTTP port (only one `--http-port` per Sprite). A second Sprite keeps the product and the agent visually separate in the demo video.

### 3.1 Demo app (“Ripple”)

A small Node.js (Express or Next.js) web app, enough to look like a real founder product:

- Marketing landing page + pricing.
- **Stripe Checkout in test mode** for a $9 or $29/month plan, plus a couple of pre-seeded test subscriptions (active, canceled, past-due) so MRR, run rate/ARR, and churn are non-zero in the briefing.
- A **signup / “download”** action that fires a PostHog event (`download` or `app_install`) so “downloads” are demoable without App Store Connect.
- A **funnel**: `landing_view` → `checkout_started` → `checkout_completed` → `dashboard_view`.
- A **deliberate bug** on a dashboard route (uncaught exception or a clearly wrong calculation) that PostHog `$exception` / error tracking will capture. Optionally a rage-click target.
- PostHog project SDK in the browser and a small server-side capture for the crash.
- Public Sprite URL (`--url-auth public`). No secrets in the client; Stripe publishable **test** key only; webhook secrets stay out of the repo (or use Stripe CLI only during setup).
- Repo on GitHub, which the agent clones on `cofounder` to reproduce and patch.

This stays a demo app, not a production product. Test-mode Stripe only.

### 3.2 Agent runtime on `cofounder`

**Custom TypeScript (or Python) orchestrator**, not a bare chat window:

1. **HTTP Service** (`sprite-env services create cofounder --http-port 8080`) exposing:
   - `GET /health`
   - `GET /tick?secret=...` — scheduled wake (daily briefing + poll PostHog/Stripe/GitHub CI). **Prefer GET** for the external cron, because a community report found POSTs to a paused, auth-gated Sprite URL could hang; Fly support could not always reproduce it, and a later retest on a clean Sprite woke on POST too ([thread](https://community.fly.io/t/an-http-post-through-the-sprite-url-doesnt-wake-a-paused-sprite-get-does/28774)). GET is the conservative choice.
   - Optional webhook receivers (PostHog, Stripe, GitHub) behind a shared secret. If a webhook is POST-only, have the cron GET `/tick` as a backup poll.
   - A simple **approval UI**: drafts (newsletter, investor update, outbound email), open PRs, and “approve / reject” — the agent never merges or sends itself.
2. **Worker loop** triggered by `/tick` or a webhook: create a Tasks API hold, run the pipeline, write state to SQLite on disk, release the hold, let the Sprite sleep.
3. **Planner model** via the **OpenRouter connector** (or a preinstalled CLI if Keith already has a Claude/Codex/Grok subscription and prefers that).
4. **Fix step:** clone the demo repo on the Sprite, `sprite-env checkpoints create`, then invoke a preinstalled coding agent (Claude Code, Codex, or Grok) with the `sprite-api-gateway` skill so it opens the GitHub PR **through the GitHub connector**. Restore the checkpoint if the sandbox is wrecked.
5. **State store:** SQLite (or JSON files) on the persistent disk: last PostHog cursor, Linear issue IDs, PR numbers, last metrics snapshot, draft documents, approval log.

**Connectors to attach to `cofounder` (minimum to satisfy the rule and the demo):**

| Priority | Connector | Job |
| --- | --- | --- |
| Required for the rule + core loop | **GitHub** | Open and watch PRs, never merge |
| Required for the core loop | **Linear** | File and update issues, link the PR |
| Required for metrics | **Stripe** | MRR, ARR/run rate, churn, subscriber counts (test mode) |
| Required for product signals | **Custom API → PostHog** | Errors, rage clicks, funnels, downloads, active users |
| Required for the briefing | **Slack (Bot)** (fallback: Resend or AgentMail) | Daily briefing; drafts, not auto-sends of investor/newsletter email |
| Strongly recommended | **OpenRouter** | Planner LLM without a key on the box |

That is more than “at least one” Sprites connector. If a dashboard is missing Linear, Slack, or Stripe during rollout, fall back: Linear/Stripe/PostHog as Custom API; briefing written to the approval UI only. **GitHub official connector should still be used** so the submission clearly uses a first-party Sprites connector.

### 3.3 Business metrics module

A first-class module, not a slide in the briefing. It runs on every `/tick` (and can run alone for the video) and writes a snapshot the briefing, investor-update draft, and approval UI all read.

**Demo sources (build these):**

| Metric | Source | How |
| --- | --- | --- |
| **MRR** | Stripe connector (test mode) | Sum of active subscription items: `quantity × unit_amount` for `interval=month`, plus annual plans prorated to a month (`amount/12`). Use test-mode subscriptions seeded in the demo app. |
| **ARR / run rate** | Derived from Stripe MRR | `ARR = MRR × 12`. Label it “ARR (run rate)” in the briefing so judges are not told it is audited financials. |
| **Churn** | Stripe | Logo churn: canceled (and optionally past-due) subscriptions in the window / starting active count. Optional revenue churn: lost MRR / starting MRR. Seed at least one cancellation in test data. |
| **Subscribers / paid customers** | Stripe | Count of `status=active` (and `trialing`, shown separately). |
| **Downloads** | PostHog Custom API | Count of a `download` (or `app_install`) event in the last 24h / 7d / 30d. The demo app fires this on a “Download” or “Get the app” control. This stands in for store download reports. |
| **Active users** | PostHog | Unique users (or distinct IDs) with any event in the last 7 and 30 days — a simple WAU/MAU. Also show DAU for the last 24 hours. |
| **Product health (same module, same snapshot)** | PostHog | New `$exception` / error groups since last tick, rage-click count, and conversion on the checkout funnel (drop-off between `checkout_started` and `checkout_completed`). These feed Linear tickets as well as the briefing. |

**Formulas to implement and show in the UI** (keep them simple and labeled “demo / test-mode”):

- `MRR = Σ monthly-normalized recurring amount of active subscriptions`
- `ARR (run rate) = MRR × 12`
- `Logo churn (period) = cancellations in period / active at period start`
- `WAU / MAU` = distinct PostHog users in 7d / 30d
- `Downloads (period)` = PostHog `download` events in period

Persist the previous snapshot so the briefing can say “MRR $87 → $116 (+$29)” instead of only a point-in-time number.

**Not in the demo, documented as later sources:**

- **RevenueCat** — official mobile subscription source of truth if the product is an iOS/Android app. No Sprites connector found; would be a Custom API. Do not block the hackathon on it.
- **App Store Connect / Google Play** — official download and proceeds reports. No Sprites connectors found; would be Custom API or a manual export. Out of scope for the weekend.

Keith’s “Matrix downloads, MRR, run rate” is treated here as **metrics: downloads, MRR, run rate** (likely a voice-to-text slip). If “Matrix” is a real product name, the same module still applies; only the demo-app branding changes.

### 3.4 Guardrails (must be visible in the demo)

- Opens PRs; **never merges**.
- Drafts newsletter and investor update; **never sends** them until Keith clicks Approve in the UI (or a Slack approve action, if time).
- Daily briefing may post to Slack automatically (it is a report to Keith, not an external send). Make that distinction obvious.
- Coding agent works in a clone + checkpoint; restore on failure.
- Stripe key is **test mode**. PostHog is a dedicated demo project.

### 3.5 Scheduling the daily briefing

Use an **external cron** that `GET`s `https://<cofounder-url>/tick?secret=...`:

- A GitHub Actions `schedule` workflow in the agent repo, or a hosted cron (cron-job.org or similar), or a tiny always-on pinger — staff suggestion in the cron thread.
- For the **video**, Keith can hit `/tick` (or a “Run briefing now” button) so you do not wait for midnight.
- If the Sprite URL stays private, the cron must present a Sprites org token; that is clumsier. For the hackathon, public URL + a high-entropy query secret + no secrets in responses is enough, with a note in the README to flip auth back after the demo.

---

## 4. Build plan (~40 hours)

Wall clock from ~3:10 PM Sat 28 Nov to 11:00 AM Mon 30 Nov, Africa/Kampala. Assume ~6–8 hours of sleep across the two nights and you have ~40 hours. **Cut from the bottom of each milestone, not from the core loop or the metrics briefing.** Sunday 8:00 PM Africa/Kampala is a hard “cameras up, stop coding” line so the video and submission are not rushed.

### Milestone A — Accounts, Sprite, connectors (2–3 h, Sat afternoon)

Keith signs up / logs in (this plan does not do that). Install CLI, `sprite login`, create `cofounder` and `demo-app`, `sprite config update --url-auth public` on both, take a first checkpoint. Enable connectors: GitHub, Linear, Stripe (test key), Custom API PostHog, Slack Bot or Resend, OpenRouter. Grant access to `cofounder` only. Smoke-test each with the Gateway Playground and a `curl` from inside the Sprite. Confirm preinstalled CLIs with `--version`.

### Milestone B — Demo app + instrumentation (5–6 h, Sat evening)

Scaffold Ripple, deploy as a Service on `demo-app:8080`, add PostHog, Stripe Checkout test mode, seed 3–5 test subscriptions (mix of active / canceled), add the download event and the deliberate crash route. Verify events in PostHog and subscriptions in the Stripe test dashboard. Push the repo to GitHub. Checkpoint both Sprites.

### Milestone C — Metrics module (3–4 h, Sat night or Sun morning)

Implement the metrics module against the Stripe and PostHog connectors: MRR, ARR/run rate, churn, subscribers, downloads, WAU/MAU, error/funnel summaries, snapshot diff. Unit-test the formulas on fixture JSON so the demo is not blocked if a live call flaps. Expose `GET /metrics` on the agent (and print a one-screen text report). **This should work before the fix-PR loop is done**, so the video still has a business story if coding-agent time slips.

### Milestone D — PostHog → Linear (3–4 h, Sun morning)

Poll PostHog for new errors / rage clicks / funnel drop-offs; dedupe; create a Linear issue with evidence (event link, stack, funnel numbers). Idempotent against SQLite. Manual trigger from `/tick` or the UI.

### Milestone E — Reproduce, patch, open PR, watch CI (7–8 h, Sun late morning–afternoon)

On a tick, for a picked Linear issue: clone the repo, checkpoint, run the coding agent to reproduce the known crash, commit, open a GitHub PR, comment the PR URL on the Linear issue. Watch check status through the GitHub connector; comment “checks green, waiting for your merge” — do not merge. This is the riskiest milestone; keep the planted bug **trivial and deterministic**.

### Milestone F — Daily briefing + approval UI (3–4 h, Sun afternoon)

Compose a briefing from the metrics snapshot + new Linear issues + PRs + drafts pending approval. Post to Slack (or show in the UI). Approval UI lists drafts and PRs; Approve/Reject is logged; no merge, no external send.

### Milestone G — Growth drafts (2–3 h, Sun late afternoon, cuttable)

One **newsletter draft** from merged/opened work (for the demo, “what would have shipped”). One **investor update draft** that embeds the metrics module (MRR, run rate, churn, downloads, active users, what broke, what was fixed). SEO PRs are **cut first** if time is short; mention them as a follow-up in the README.

### Milestone H — Scheduling, polish, failure modes (2 h)

Wire GitHub Actions or hosted cron to `GET /tick`. Handle connector 403/429, empty metrics, coding-agent failure (leave the Linear issue open, say so in the briefing). README: architecture, connectors used, how to run, guardrails, test-mode disclaimer.

### Milestone I — Video, post, submit (3 h, start by Sun 8:00 PM Africa/Kampala)

One-take demo (script below), post with `@flydotio`, submit the form with code link, demo link, and the description at the top of this plan. Aim to submit **before 10:00 AM Monday Africa/Kampala**, not at 10:59.

**If time runs out:** ship A–F + I with a planted bug and a live metrics briefing. G is optional. A broken coding-agent PR is still demoable if Linear + a manual-looking PR already exist; do not skip metrics or the briefing.

---

## 5. Demo video script (one take, ~90–120 seconds)

Goal: one continuous screen recording. Have both Sprite URLs, Linear, GitHub, Stripe test dashboard, PostHog, and Slack/UI already logged in. Rehearse once.

1. **Title card / first line (5s).** “Cofounder in a Box — a founder agent on a Fly.io Sprite.”
2. **The product (10s).** Open the Ripple demo app. Show pricing and a test checkout. Mention it is Stripe test mode.
3. **Break it (10s).** Click the planted bug (dashboard crash or wrong total). Show the error in the browser.
4. **PostHog (10s).** Flip to PostHog: the exception (and optionally a funnel drop) has landed.
5. **Wake the agent (10s).** Hit “Run now” / `GET /tick` on the cofounder Sprite. Optional: flash `sprite exec` or the Service log so judges see it is a Sprite.
6. **Linear (10s).** The issue appears with the PostHog evidence attached.
7. **Fix PR (20s).** The agent clones, patches, opens a GitHub PR linked to the Linear issue. Show the PR body and “checks running / green.” Say out loud: “It opens the PR. It does not merge.”
8. **Morning briefing with metrics (20s).** Open Slack or the approval UI. Read: MRR, ARR/run rate, churn, downloads, WAU, new error, the new ticket, the new PR, and a draft investor update waiting for approval. Point at the approve button.
9. **Close (5s).** “Personal agent, on a Sprite, using GitHub, Linear, Stripe, and PostHog connectors. Code at \<url\>.”

Record a backup take. Export 1080p. Post on X, Bluesky, LinkedIn, or Reddit, tag **@flydotio**.

---

## 6. What Keith needs to set up (no automation in this plan)

Do these in parallel with Milestone A. This plan does not create accounts or paste keys into a Sprite.

**Required**

- **Fly.io account** on the Free plan. Add a card if he wants the monthly $5 and the $30 Sprites credit (if eligible). Confirm Sprite quota (max 3 on Free) and billing alerts. ([Free plan](https://docs.fly.io/about/free-plan), [Hacksgiving](https://fly.io/hacksgiving/))
- **Sprites CLI** on his machine; `sprite login`.
- **GitHub account** and a new public repo for the demo app (and one for the agent, or a monorepo). Authorize the **GitHub Sprites connector** with enough scope to open PRs on that repo (typically `repo` for a private repo; a public repo can use narrower scopes — confirm on the consent screen).
- **Linear workspace**, one team for the demo, personal API key with create-issue and create-comment (not a full admin key). Add the **Linear connector** and grant `cofounder` access.
- **PostHog project** (US or EU cloud, free tier). Project API key (client) for the demo app; **personal API key** for the Custom API connector, with query read access. Record project ID and region.
- **Stripe account, test mode only.** Secret **test** key for the Stripe connector and demo-app server; publishable test key for Checkout. Seed a few test subscriptions. Do not use live keys.
- **LLM access:** an **OpenRouter** key (or enable managed OpenRouter if the org offers it), **and/or** a Claude / ChatGPT Codex / Grok subscription for the preinstalled coding CLI used in the fix step. Hacksgiving says to bring your own model subscription.
- **Briefing channel:** a Slack workspace and the **Slack (Bot)** connector (install the bot into one private channel), **or** a Resend domain/API key, **or** rely on the approval UI only.
- **Public post account** on X, Bluesky, LinkedIn, or Reddit, able to tag `@flydotio`.
- **External cron** (GitHub Actions on the agent repo, or a hosted cron) for `GET /tick` after the app is public.

**Not required for the weekend**

- RevenueCat, App Store Connect, Google Play, Gmail, a real mobile app, a real investor list, a custom domain for Resend (the UI-only briefing is enough if email is slow).

**Security reminders for Keith**

- Create connectors in the Fly dashboard; do not put provider tokens in the Sprite env or in git.
- Grant each connector only to `cofounder`, not allow-all, if the UI allows.
- Stripe test mode, PostHog demo project, Linear demo team.

---

## 7. Risks and rule ambiguities

- **Connector rollout:** Linear, Slack, Stripe, or managed OpenRouter may be missing from this org’s dashboard. Have Custom API fallbacks ready; keep official GitHub in the critical path.
- **No native cron.** External wake is a hard dependency for “daily” behavior. For the video, a manual `/tick` is enough.
- **POST-to-paused-Sprite wakeup** is not 100% reliable in a community report; use GET for the scheduler.
- **Free plan burn:** a stuck Task heartbeat or a long coding-agent session bills compute. A forgotten hold can also push the org over $5 and onto Pay As You Go for the whole month. Heartbeat must expire; watch the billing page.
- **Coding-agent variance:** the planted bug must be easy. Budget time for a hand-written patch the agent only has to commit and PR, as a fallback, but prefer a real agent-authored fix for the tape.
- **PostHog lag:** client exceptions may take seconds to minutes to appear. In the video, wait or pre-trigger the error once before recording so the event is already in PostHog, then trigger it again on camera if needed.
- **“Built during Hacksgiving week” (Nov 23–29):** this plan and any work from today (Sat 28) through the deadline are inside the week in PST. The rules do not define whether libraries, official examples, or pre-existing personal code may be reused. **Start the repos empty this weekend. Do not import a pre-built agent.** Using public SDKs and the Sprite base image is normal and should be fine; do not submit an older product with a thin wrapper.
- **“Personal agent”:** a founder’s agent is a reasonable reading of “personal.” Unconfirmed whether a demo tenant (not Keith’s real company) weakens the “personal” requirement. Keep the pitch “a personal cofounder agent, demonstrated on a sample product.”
- **Custom API as a “Sprites connector”:** official docs treat Custom API as a connector type, so PostHog via Custom API should count, but the page also winks at partner connectors. Do not rely on Custom API alone — use GitHub (and Stripe/Linear if present).
- **Share vs score:** “Post your agent… with a short demo, and tag us @flydotio.” Video “bonus points” “won’t actually affect your score,” but a demo is still a required submission element (“link to your code and your demo”). Post the demo anyway.
- **One entry per developer.** Do not double-submit.
- **Fly.io Terms of Service** apply. Test-mode payments, no abuse of connectors, no scraping that violates ToS.
- **docs inconsistencies** to verify on the real Sprite: Ubuntu 25.10 vs 26.04; preinstalled Grok/Pi/Antigravity; checkpoint process-state wording.
- **sprites.ai** is a different company/product with its own PostHog/Gmail integrations. It is not Fly.io Sprites. Ignore it.

Questions: [customer-success@email.fly.io](mailto:customer-success@email.fly.io) (from the Hacksgiving page).

---

## 8. Rules-compliance checklist

Every rule below is taken from [https://fly.io/hacksgiving/](https://fly.io/hacksgiving/). Verdict: **Met / Planned / Ambiguous**.

| Rule (verbatim or close paraphrase) | How this plan meets it | Verdict |
| --- | --- | --- |
| Hacksgiving runs Monday, Nov 23 through Sunday, Nov 29. Submissions close **before midnight PST on November 29**. | Work starts after this plan, still inside the window. Submit by **10:00 AM Mon 30 Nov, Africa/Kampala**, ahead of **11:00 AM** (= midnight PST). | **Planned** (deadline is clear enough; exact “midnight on the 29th” is end of Sunday PST). |
| **Your project must be built during Hacksgiving week.** | New repos, no imported pre-existing agent. Using official SDKs and the Sprite image only. Week already started Nov 23; remaining work is Nov 28–29 PST. | **Planned**, with **ambiguity** on how much boilerplate reuse is allowed — keep repos greenfield. |
| **Your project must be an agent that runs on Fly.io Sprites** | Orchestrator + Service + Tasks API on the `cofounder` Sprite; demo app on a second Sprite. | **Planned** |
| **…using at least one connector** | GitHub, Linear, Stripe, Custom API (PostHog), Slack or Resend/AgentMail, OpenRouter. At least GitHub + Stripe + Linear intended. | **Planned** (Custom-API-only would be weaker; we will not do that). |
| **You need a Fly.io account to enter.** Create it yourself or ask a coding agent to do it for you. | Keith must have / create the account (this research pass does not sign up). | **Planned** — blocked on Keith. |
| **Use any AI tools you like to help you build.** | Allowed; preinstalled CLIs + OpenRouter. | **Met** (rule is a permission, not a deliverable). |
| Each submission needs a **link to your code**, a **demo**, and a **short description** of what the agent does. | Public GitHub repo, recorded demo posted and linked, description drafted at the top of this plan. | **Planned** |
| **Share:** post on X, Bluesky, LinkedIn, or Reddit with a short demo, tag **@flydotio**. Video demos “always earn bonus points, but won’t actually affect your score.” | Milestone I includes the post and tag. Video is in the plan even if it does not change the score. | **Planned**; **slight ambiguity** whether a non-video link (screenshots) would satisfy “demo,” so we will post a video. |
| Developers everywhere are welcome to submit **1 entry**. | Single submission for Keith. | **Planned** |
| Projects have to follow the **Fly.io terms of service**. | Test-mode Stripe, demo PostHog project, no live charges, no key leakage, public demo URLs without secrets. Review ToS before submit: https://fly.io/legal/terms-of-service/ (confirm URL at submit time). | **Planned** — full ToS review is still on Keith at submit time. |
| Judges pick winners of all three prizes; announced **Tuesday, December 1, 2026** by email. | No build action; be ready to reply to email. | **Met** (informational) |
| Suggested (not a hard rule): use a partner connector. | Linear, Stripe, and/or Slack/Resend/OpenRouter are catalog partners/community connectors. | **Planned** (optional but we do it) |

**Checklist verdict:** no rule is currently failed. The project is **compliant if the plan is followed**, with two watch-outs: (1) keep the work greenfield this week, and (2) actually post a tagged demo and submit before 11:00 AM Monday Africa/Kampala. The only items that can slip from Planned to failed are operational: no Fly.io account, no connector used in the running agent, missing public code/demo/description, or a late submit.

---

## 9. Source list (primary)

- https://fly.io/hacksgiving/
- https://docs.fly.io/sprites
- https://docs.fly.io/sprites/quickstart
- https://docs.fly.io/sprites/working-with-sprites
- https://docs.fly.io/sprites/keeping-sprites-running
- https://docs.fly.io/sprites/concepts/lifecycle
- https://docs.fly.io/sprites/concepts/services
- https://docs.fly.io/sprites/concepts/checkpoints
- https://docs.fly.io/sprites/concepts/connectors
- https://docs.fly.io/sprites/concepts/networking
- https://docs.fly.io/sprites/cli/commands
- https://docs.fly.io/about/free-plan
- https://docs.fly.io/sprites/api/connectors/list-connectors
- https://fly.io/sprites/
- https://fly.io/sprites/ecosystem/
- https://fly.io/connectors/
- https://fly.io/sprites/agent-ready.md
- https://fly.io/changelog/another-batch-of-sprites-connectors/
- https://sprites.dev/install.sh
- https://docs.sprites.dev (same overview as docs.fly.io/sprites)
- https://github.com/superfly/sprites-docs
- https://community.fly.io/t/sprite-cron-scheduled-wakeup/26829
- https://community.fly.io/t/an-http-post-through-the-sprite-url-doesnt-wake-a-paused-sprite-get-does/28774
- https://posthog.com/docs/api/personal-api-keys
- https://posthog.com/docs/api/queries

Not used as a Fly.io source: https://www.sprites.ai/ (different product).
