import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTick, getPublicState } from "./modules/tick.js";
import { collectMetrics, formatMetricsReport } from "./modules/metrics.js";
import { handleChat, getThread } from "./modules/chat.js";
import { listBotsPublic, getBot } from "./modules/bots.js";
import {
  loadState,
  saveState,
  type BoardColumnId,
  type IssueWorkflowState,
} from "./lib/store.js";
import { ensureDemoSeed } from "./modules/seed.js";
import { buildBoard } from "./modules/board.js";
import {
  getNote,
  granolaConfigured,
  handleGranolaWebhook,
  listNotes,
  syncMeetingNotes,
  verifyGranolaWebhookSecret,
} from "./modules/granola.js";
import {
  MOCK,
  refreshConnections,
  listDiscovered,
  connectionId,
  providerStatus,
  type GatewayProvider,
} from "./lib/connectors.js";
import { mergePullRequest } from "./modules/github.js";
import {
  handleTelegramUpdate,
  setupTelegramWebhook,
  telegramConfigured,
  telegramStatus,
  verifyTelegramSecret,
  type TelegramUpdate,
} from "./modules/telegram.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const TICK_SECRET = process.env.TICK_SECRET || "dev-tick-secret";

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "../public")));

function authorizeTick(req: express.Request): boolean {
  const q = String(req.query.secret || "");
  const h = String(req.headers["x-tick-secret"] || "");
  return q === TICK_SECRET || h === TICK_SECRET;
}

app.get("/health", async (_req, res) => {
  res.json({
    ok: true,
    app: "cofounder",
    mock: MOCK,
    telegram: telegramConfigured(),
    at: new Date().toISOString(),
  });
});

app.get("/api/telegram/status", async (_req, res) => {
  res.json(await telegramStatus());
});

/** Telegram → Sprite wake path (desk HQ when you're away). */
app.post("/api/telegram/webhook", async (req, res) => {
  if (!verifyTelegramSecret(String(req.headers["x-telegram-bot-api-secret-token"] || ""))) {
    return res.status(401).json({ error: "bad telegram secret" });
  }
  try {
    const update = req.body as TelegramUpdate;
    // Answer quickly so Telegram doesn't retry; process next.
    res.json({ ok: true });
    await handleTelegramUpdate(update);
  } catch (err) {
    const message = err instanceof Error ? err.message : "telegram failed";
    console.error("[telegram]", message);
    if (!res.headersSent) res.status(500).json({ error: message });
  }
});

/** Prefer GET for external cron — wakes paused Sprites more reliably. */
app.get("/tick", async (req, res) => {
  if (!authorizeTick(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  try {
    const result = await runTick();
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "tick failed";
    console.error(message);
    res.status(500).json({ error: message });
  }
});

app.post("/tick", async (req, res) => {
  if (!authorizeTick(req)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  try {
    const result = await runTick();
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "tick failed";
    res.status(500).json({ error: message });
  }
});

app.get("/metrics", async (_req, res) => {
  try {
    const state = loadState();
    const { snapshot } = await collectMetrics();
    const text = formatMetricsReport(snapshot, state.previousMetrics);
    res.type("text").send(text);
  } catch (err) {
    const message = err instanceof Error ? err.message : "metrics failed";
    res.status(500).type("text").send(message);
  }
});

app.get("/metrics.json", async (_req, res) => {
  try {
    const { snapshot } = await collectMetrics();
    res.json(snapshot);
  } catch (err) {
    const message = err instanceof Error ? err.message : "metrics failed";
    res.status(500).json({ error: message });
  }
});

app.get("/api/state", (_req, res) => {
  res.json(getPublicState());
});

app.get("/api/board", (_req, res) => {
  const state = getPublicState();
  res.json({
    columns: state.board || buildBoard(state),
    issues: state.issues,
    prs: state.prs,
    at: new Date().toISOString(),
  });
});

const BOARD_COLUMNS_VALID: BoardColumnId[] = [
  "triage",
  "doing",
  "needs_pr",
  "in_review",
  "done",
];

const COLUMN_TO_WORKFLOW: Record<
  BoardColumnId,
  { state: IssueWorkflowState; stateName: string }
> = {
  triage: { state: "triage", stateName: "Triage" },
  doing: { state: "started", stateName: "In Progress" },
  needs_pr: { state: "needs_pr", stateName: "Needs PR" },
  in_review: { state: "started", stateName: "In Review" },
  done: { state: "completed", stateName: "Done" },
};

app.post("/api/board/move", (req, res) => {
  const issueId = String(req.body?.issueId || "");
  const column = req.body?.column as BoardColumnId;
  if (!issueId || !BOARD_COLUMNS_VALID.includes(column)) {
    return res.status(400).json({
      error: "issueId and column (triage|doing|needs_pr|in_review|done) required",
    });
  }
  const state = loadState();
  const issue = state.issues.find(
    (i) => i.linearId === issueId || i.identifier === issueId,
  );
  if (!issue) return res.status(404).json({ error: "issue not found" });

  const mapped = COLUMN_TO_WORKFLOW[column];
  issue.boardColumn = column;
  issue.state = mapped.state;
  issue.stateName = mapped.stateName;

  saveState(state);
  const publicState = getPublicState();
  res.json({
    ok: true,
    board: buildBoard(loadState()),
    state: publicState,
  });
});

app.get("/api/notes", async (_req, res) => {
  try {
    if (granolaConfigured()) await syncMeetingNotes();
  } catch (err) {
    console.warn("[granola] list sync", err);
  }
  res.json({
    notes: listNotes(),
    granola: granolaConfigured(),
    at: new Date().toISOString(),
  });
});

app.get("/api/notes/:id", (req, res) => {
  const note = getNote(req.params.id);
  if (!note) return res.status(404).json({ error: "note not found" });
  res.json({ note });
});

app.post("/api/granola/webhook", async (req, res) => {
  const secret =
    String(req.headers["x-granola-signature"] || "") ||
    String(req.headers["authorization"] || "");
  if (!verifyGranolaWebhookSecret(secret)) {
    return res.status(401).json({ error: "bad granola secret" });
  }
  try {
    const result = await handleGranolaWebhook(req.body || {});
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "granola webhook failed";
    res.status(500).json({ error: message });
  }
});

app.get("/api/bots", async (_req, res) => {
  await refreshConnections();
  res.json({ bots: listBotsPublic(), mock: MOCK });
});

function connectorsPayload(discovered: ReturnType<typeof listDiscovered>) {
  const needed: Array<{
    key: GatewayProvider;
    label: string;
    why: string;
    group: string;
    required: boolean;
  }> = [
    { key: "github", label: "GitHub", why: "Fix PRs · never merges", group: "shipping", required: true },
    { key: "linear", label: "Linear", why: "Issues from product signals", group: "shipping", required: false },
    { key: "stripe", label: "Stripe", why: "MRR / ARR / churn", group: "finance", required: false },
    { key: "posthog", label: "PostHog (Custom API)", why: "Downloads · WAU · exceptions", group: "shipping", required: false },
    { key: "slack_bot", label: "Slack (Bot)", why: "Daily briefing delivery", group: "support", required: false },
    { key: "resend", label: "Resend", why: "Approve-then-send email", group: "outreach", required: false },
    { key: "ollama", label: "Ollama", why: "Primary AI via Sprites gateway", group: "core", required: false },
    { key: "openai", label: "OpenAI", why: "Fallback LLM", group: "core", required: false },
    { key: "openrouter", label: "OpenRouter", why: "Fallback LLM", group: "core", required: false },
  ];
  const bots = needed.map((n) => ({
    ...n,
    status: providerStatus(n.key),
    connectionId: connectionId(n.key) || null,
  }));
  const liveCount = bots.filter((b) => b.status === "live").length;
  return {
    mock: MOCK,
    at: new Date().toISOString(),
    scannedAt: discovered.at ? new Date(discovered.at).toISOString() : null,
    publicUrl: process.env.PUBLIC_URL || null,
    sprite: "cofounder",
    tickSecretConfigured: Boolean(process.env.TICK_SECRET),
    tickSecretHint: TICK_SECRET === "dev-tick-secret" ? "dev-tick-secret" : "(custom)",
    granola: granolaConfigured(),
    telegram: telegramConfigured(),
    dashboard: "https://fly.io/dashboard",
    connectorsDashboard: "https://fly.io/dashboard",
    docs: "https://docs.fly.io/sprites/concepts/connectors",
    hacksgiving: "https://fly.io/hacksgiving/",
    llm: "ollama",
    liveCount,
    connectionCount: discovered.connections.length,
    connections: discovered.connections,
    available: discovered.available.filter((a) =>
      [
        "github",
        "stripe",
        "linear",
        "resend",
        "slack_bot",
        "slack",
        "ollama",
        "openai",
        "openrouter",
        "custom_api",
        "agentmail",
        "apify",
      ].includes(a.provider),
    ),
    bots,
    checklist: [
      {
        id: "sprite",
        label: "Agent runs on Sprite cofounder",
        done: true,
      },
      {
        id: "mock",
        label: "MOCK_CONNECTORS off (live gateway)",
        done: !MOCK,
      },
      {
        id: "connector",
        label: "At least one Sprites connector live",
        done: liveCount > 0,
      },
      {
        id: "github",
        label: "GitHub connector granted to cofounder",
        done: providerStatus("github") === "live",
      },
      {
        id: "tick",
        label: "Tick secret set on Sprite service",
        done: Boolean(process.env.TICK_SECRET),
      },
    ],
    note:
      "Provider API keys stay in the Fly Connectors dashboard — never pasted into Sprite env. This page only rescans gateway/list and shows status.",
  };
}

/** Connected + available Sprites connectors (from gateway/list). */
app.get("/api/connectors", async (_req, res) => {
  const discovered = await refreshConnections(true);
  res.json(connectorsPayload(discovered));
});

/** Force a fresh gateway/list scan (Settings → Rescan). */
app.post("/api/connectors/refresh", async (_req, res) => {
  const discovered = await refreshConnections(true);
  res.json(connectorsPayload(discovered));
});

app.get("/api/threads/:botId", (req, res) => {
  const bot = getBot(req.params.botId);
  const topicId = String(req.query.topic || "general");
  res.json({
    botId: bot.id,
    topicId,
    bot,
    messages: getThread(bot.id, topicId),
  });
});

/** Conversational interface — botId + topicId for nested connector threads. */
app.post("/api/chat", async (req, res) => {
  try {
    const message = String(req.body?.message || "");
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const botId = String(req.body?.botId || req.body?.channel || "cofounder");
    const topicId = String(req.body?.topicId || req.body?.topic || "general");
    const tickSecret = String(
      req.body?.tickSecret || req.headers["x-tick-secret"] || "",
    );
    const result = await handleChat({
      message,
      botId,
      topicId,
      history,
      tickSecret,
      tickAuthorized: tickSecret === TICK_SECRET,
    });
    res.json({
      ok: true,
      reply: result.reply,
      actions: result.actions,
      artifacts: result.artifacts || [],
      botId: result.botId,
      topicId: result.topicId,
      thread: result.thread,
      state: result.state,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "chat failed";
    res.status(500).json({ error: message });
  }
});

app.post("/api/drafts/:id/decide", (req, res) => {
  const action = String(req.body?.action || "");
  if (action !== "approved" && action !== "rejected") {
    return res.status(400).json({ error: "action must be approved|rejected" });
  }
  const state = loadState();
  const draft = state.drafts.find((d) => d.id === req.params.id);
  if (!draft) return res.status(404).json({ error: "draft not found" });
  if (draft.status !== "pending") {
    return res.status(409).json({ error: "draft already decided" });
  }

  // Guardrail: tick/cron never sends. Explicit @email “send to …” uses Resend.
  draft.status = action;
  draft.decidedAt = new Date().toISOString();
  state.approvalLog.push({
    at: draft.decidedAt,
    draftId: draft.id,
    action,
  });
  saveState(state);

  res.json({
    ok: true,
    draft,
    note:
      action === "approved"
        ? "Logged approval. Open @email and say “send to you@domain.com” to deliver via Resend."
        : "Draft rejected.",
  });
});

app.post("/api/prs/:number/merge", (_req, res) => {
  try {
    mergePullRequest();
  } catch (err) {
    const message = err instanceof Error ? err.message : "blocked";
    return res.status(403).json({ error: message, mergeBlocked: true });
  }
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "../public/index.html"));
});

app.listen(PORT, () => {
  console.log(
    `Cofounder agent on :${PORT} (MOCK_CONNECTORS=${MOCK ? "1" : "0"})`,
  );
  try {
    const seeded = ensureDemoSeed(loadState());
    saveState(seeded);
    console.log(
      `[demo] seed v${seeded.demoSeedVersion || 0} · threads=${Object.keys(seeded.threads).length}`,
    );
  } catch (err) {
    console.warn("[demo] seed failed", err);
  }
  refreshConnections(true)
    .then((c) => {
      console.log(
        `[connectors] discovered ${c.connections.length} connection(s)`,
      );
      void listDiscovered;
    })
    .catch((err) => console.warn("[connectors] refresh failed", err));

  setupTelegramWebhook()
    .then((url) => {
      if (url) console.log(`[telegram] ready at ${url}`);
      else console.log("[telegram] skipped (no TELEGRAM_BOT_TOKEN)");
    })
    .catch((err) => console.warn("[telegram] webhook setup failed", err));
});
