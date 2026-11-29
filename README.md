# Cofounder in a Box

Personal founder agent on a [Fly.io Sprite](https://fly.io/sprites/). Watches a demo product (**Ripple**) through PostHog and Stripe, files Linear issues for real problems, opens fix PRs on GitHub, and delivers a daily briefing of MRR, run rate, what broke, what it fixed, and what still needs your approval. It drafts the newsletter and investor update too — and it **never merges or sends without you**.

Hacksgiving 2026 submission.

## Sprites

| Sprite | URL | Role |
| --- | --- | --- |
| `cofounder` | https://cofounder-b635i.sprites.app | Agent HTTP Service + approval UI |
| `demo-app` | https://demo-app-b635i.sprites.app | Ripple demo product |

Both use `--url-auth public` for the hackathon demo.

## Monorepo

```
apps/demo-app   # Ripple (Express) — Stripe test, PostHog, planted crash, download event
apps/cofounder  # Agent — /tick, metrics, Linear, GitHub PR, briefing + approval UI
```

## Local development

```bash
cp .env.example .env
# Keep MOCK_CONNECTORS=1 for fixture mode (no provider tokens)
npm install
npm run dev:demo    # :8080 Ripple
npm run dev:agent   # :8080 agent (use another PORT if both local)
npm run test:metrics
```

Agent tick:

```bash
curl "http://localhost:8080/tick?secret=dev-tick-secret"
curl http://localhost:8080/metrics
```

### Cofounder CRM (desk HQ)

The UI at `/` is a founder CRM, not a chat wall:

- **Today** — next meeting, Needs you (approvals), Linear conversion board strip, latest Granola note
- **Board** — Triage → Doing → Needs PR → In review → Done (Linear issues + linked PRs; never auto-merges)
- **Meetings** — agenda with linked Granola summaries
- **Notes** — Granola meeting notes (`GRANOLA_API_KEY` or demo seed)
- **Ask Cofounder** — slide-over agent desk (`@stripe` `@linear` `@notes` …)

Nothing goes out without you.

Connector bots (same APIs as before):

| Bot | Handles |
| --- | --- |
| `@cofounder` | Orchestrator, `run tick`, briefing |
| `@stripe` | MRR / ARR / churn / subscribers |
| `@posthog` | Downloads, WAU, exceptions, funnel |
| `@linear` | Filed issues |
| `@github` | Fix PRs (never merges) |
| `@slack` | Briefing delivery |
| `@cursor` | Coding handoff briefs (Nomo-watchable on Mac) |
| `@calendar` | Agenda · schedule · conflicts (Sprite-local; Google via Custom API) |
| `@notes` | Granola meeting summaries + action items |
| `#investors` | Investor update drafts + approve/reject (never auto-sends) |

```bash
curl -X POST https://cofounder-b635i.sprites.app/api/chat \
  -H "Content-Type: application/json" \
  -d "{\"botId\":\"stripe\",\"message\":\"What's my MRR?\",\"tickSecret\":\"dev-tick-secret\"}"
```

List bots: `GET /api/bots` · thread history: `GET /api/threads/:botId`

### Telegram (on the go)

Same agents as the desk HQ, via a Telegram bot that hits the **cofounder Sprite** webhook (wakes the microVM):

1. Message [@BotFather](https://t.me/BotFather) → `/newbot` → copy the token.
2. Set on the Sprite service: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_IDS=<your chat id>`, optional `TELEGRAM_WEBHOOK_SECRET`, `PUBLIC_URL=https://cofounder-b635i.sprites.app`.
3. Restart the `cofounder` service — it registers `POST /api/telegram/webhook`.
4. DM the bot: `/start`, `/use stripe`, `MRR`, `@github list PRs`, `/tick`.

Status: `GET /api/telegram/status`. There is no official Sprites Telegram connector yet, so the BotFather token lives in the Sprite **service env** (not in the repo).

### Cloud tooling on the Sprite

Already on `cofounder` (Ubuntu microVM):

| Tool | Path / notes |
| --- | --- |
| Claude Code | `~/.local/bin/claude` |
| Codex | `~/.local/bin/codex` |
| **Cursor Agent CLI** | `~/.local/bin/cursor-agent` |
| Gemini / Grok / Muse / Pi | under `~/.local/bin/` |

For full **Cursor Cloud Agents** (self-hosted worker on a Sprite): Fly dashboard → Sprites → Integrations → Cursor Cloud Agents → paste a Cursor API key. That creates a `cursor-*` Sprite your phone/desktop Cloud Agents can drive. Pair with [Nomo](https://nomo.gg/) on a Mac to watch sessions.

**Nomo**: watches Cursor sessions on iPhone. Windows installer currently refuses `\ ` paths — pair from a Mac.

## Connectors (Sprites only)

**Do not paste provider API keys into the Sprite environment.** Create connectors in the Fly dashboard, grant access to `cofounder`. The agent discovers them via `GET /api/connectors` (env IDs still override).

| Bot | Connector |
| --- | --- |
| @github | **GitHub** (OAuth) |
| @stripe | **Stripe** (test key) |
| @linear | **Linear** |
| @posthog | **Custom API** → PostHog |
| @slack | **Slack (Bot)** |
| @email | **Resend** (not Gmail) — approve, then `send to …` |
| @cursor / planner | **Ollama** (Cloud via Sprites connector) |
| @calendar | Sprite agenda (+ optional **Custom API → Google Calendar**) |
| @notes | **Granola** via `GRANOLA_API_KEY` on Sprite env (demo seed if unset) |

`MOCK_CONNECTORS` is unset on the live Sprite so missing connectors fall back to fixtures per provider until you connect them.

CRM APIs: `GET /api/board` · `GET /api/notes` · `POST /api/granola/webhook`

## Plan coverage (Hacksgiving)

| Milestone | Status |
| --- | --- |
| A Sprites + public URLs | Done (`cofounder`, `demo-app`) |
| B Ripple demo + PostHog/Stripe hooks | Done (mock/live via env) |
| C Metrics module + tests | Done (`/metrics`, fixtures) |
| D PostHog → Linear | Done on `/tick` (mock/live) |
| E Fix PR never-merge | Done (mock PR + live connector path; coding CLI optional) |
| F Briefing + approval UI | Done (messaging HQ) |
| G Growth drafts | Done (newsletter + investor + LinkedIn + email bots) |
| H Cron | Done (`.github/workflows/cofounder-tick.yml`) |
| I Video/submit | Pending (Keith) |

## Guardrails

- Opens PRs; **never merges** (`POST /api/prs/:n/merge` returns 403).
- Drafts newsletter / investor / LinkedIn; Approve only logs intent — agent does not send or publish.
- Daily briefing may post to Slack (report to you, not an external send).
- Stripe is **test mode**. Metrics labeled demo / test-mode.
- Brand marks under `/logos` are official Simple Icons / Wikimedia / site favicons — not handmade stand-ins.

## Scheduling

External cron should `GET https://cofounder-b635i.sprites.app/tick?secret=...` (GET preferred for waking paused Sprites). For the demo video, use **Run tick now** in the approval UI.
