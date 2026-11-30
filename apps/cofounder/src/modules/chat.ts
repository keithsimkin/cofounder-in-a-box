import {
  MOCK,
  gatewayJson,
  isLive,
  llmProvider,
} from "../lib/connectors.js";
import {
  loadState,
  saveState,
  threadKey,
  uid,
  type AgentState,
  type ThreadMessage,
} from "../lib/store.js";
import type { Artifact } from "../lib/artifacts.js";
import {
  actionsArtifact,
  briefingArtifact,
  checklistArtifact,
  connectorArtifact,
  draftArtifact,
  funnelArtifact,
  issueArtifact,
  issueListArtifact,
  metricsArtifact,
  prArtifact,
  prListArtifact,
} from "../lib/artifacts.js";
import { runTick } from "./tick.js";
import { collectMetrics, formatMetricsReport } from "./metrics.js";
import { getBot, getTopic, type BotId, type BotDef } from "./bots.js";
import { ensureGrowthDrafts } from "./briefing.js";
import { resendConfigured, sendApprovedDraft } from "./resend.js";
import { ensureDemoSeed } from "./seed.js";
import {
  agendaArtifact,
  calendarLive,
  cancelEvent,
  findConflicts,
  formatWhen,
  listEvents,
  parseScheduleCommand,
  scheduleEvent,
  tryPullGoogleCalendar,
} from "./calendar.js";
import { listNotes, granolaConfigured } from "./granola.js";
import { buildBoard } from "./board.js";

export type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type BotReply = {
  reply: string;
  actions: string[];
  artifacts?: Artifact[];
};

export type ChatResult = {
  reply: string;
  actions: string[];
  artifacts?: Artifact[];
  state: AgentState;
  botId: BotId;
  topicId: string;
  thread: ThreadMessage[];
};

function money(n: number | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `$${n.toFixed(2)}`;
}

function appendThread(
  state: AgentState,
  botId: string,
  topicId: string,
  messages: Omit<ThreadMessage, "id" | "botId" | "topicId">[],
): ThreadMessage[] {
  // ensure seed present before mutating threads
  if (!state.demoSeedVersion) {
    const seeded = ensureDemoSeed(state);
    Object.assign(state, seeded);
  }
  const key = threadKey(botId, topicId);
  // Migrate legacy bot-only threads into general.
  if (!state.threads[key] && topicId === "general" && state.threads[botId]?.length) {
    state.threads[key] = state.threads[botId];
  }
  const thread = state.threads[key] ? [...state.threads[key]] : [];
  for (const m of messages) {
    thread.push({
      id: uid("msg"),
      botId,
      topicId,
      ...m,
    });
  }
  state.threads[key] = thread.slice(-80);
  saveState(state);
  return state.threads[key];
}

function summarize(state: AgentState): BotReply {
  const m = state.latestMetrics;
  const pending = state.drafts.filter((d) => d.status === "pending");
  const openPrs = state.prs.filter((p) => p.status !== "closed");
  const reply = [
    "## HQ status",
    "",
    m
      ? [
          `- **MRR** ${money(m.mrr)} · **ARR** ${money(m.arr)} · churn ${(m.churnLogo * 100).toFixed(1)}%`,
          `- **WAU** ${m.wau} · downloads 24h ${m.downloads24h} · new exceptions ${m.exceptionsNew}`,
        ].join("\n")
      : "- No metrics snapshot yet — ask me to **run tick**.",
    `- **Linear** ${state.issues.length} issues · **PRs** ${openPrs.length} open · **drafts** ${pending.length} pending`,
    "",
    "Tag a specialist: `@stripe` `@posthog` `@linear` `@github` `@slack` or `#investors`.",
  ]
    .filter(Boolean)
    .join("\n");

  const artifacts: Artifact[] = [];
  if (m) {
    artifacts.push(
      metricsArtifact("HQ snapshot", [
        { label: "MRR", value: money(m.mrr), tone: "ok" },
        { label: "ARR", value: money(m.arr) },
        {
          label: "Churn",
          value: `${(m.churnLogo * 100).toFixed(1)}%`,
          tone: "warn",
        },
        { label: "WAU", value: String(m.wau) },
        {
          label: "Exceptions",
          value: String(m.exceptionsNew),
          tone: m.exceptionsNew ? "bad" : "ok",
        },
        { label: "Pending drafts", value: String(pending.length), tone: "warn" },
      ]),
    );
  }
  for (const pr of openPrs.slice(0, 2)) {
    artifacts.push(
      prArtifact({
        number: pr.number,
        title: pr.title,
        url: pr.url,
        status: pr.status,
        linearId: pr.linearId,
      }),
    );
  }
  artifacts.push(
    actionsArtifact("Agent actions", [
      { label: "Run tick", prompt: "run tick", primary: true },
      { label: "Show drafts", prompt: "show drafts" },
      { label: "What broke?", prompt: "what broke?" },
    ]),
  );
  return { reply, actions: ["status"], artifacts };
}

function decideDraft(
  state: AgentState,
  needle: string,
  action: "approved" | "rejected",
  onlyType?: "newsletter" | "investor_update" | "linkedin_post" | "outbound_email",
): string {
  const pending = state.drafts.filter(
    (d) =>
      d.status === "pending" && (!onlyType || d.type === onlyType),
  );
  if (!pending.length) {
    return onlyType
      ? `No pending ${onlyType.replaceAll("_", " ")} drafts.`
      : "No pending drafts to decide on.";
  }

  const match =
    pending.find((d) => d.id === needle) ||
    pending.find((d) => d.type.includes(needle)) ||
    pending.find((d) => d.title.toLowerCase().includes(needle)) ||
    (needle === "all" ||
    needle === "newsletter" ||
    needle === "investor" ||
    needle === "linkedin" ||
    needle === "post"
      ? pending.find((d) =>
          needle === "all"
            ? true
            : needle === "investor"
              ? d.type === "investor_update"
              : needle === "linkedin" || needle === "post"
                ? d.type === "linkedin_post"
                : d.type === "newsletter",
        )
      : undefined) ||
    pending[0];

  if (!match) return `Couldn't find a pending draft matching “${needle}”.`;

  match.status = action;
  match.decidedAt = new Date().toISOString();
  state.approvalLog.push({
    at: match.decidedAt,
    draftId: match.id,
    action,
  });
  saveState(state);

  return action === "approved"
    ? `Logged approval for “${match.title}” (${match.id}). I never send it — copy the draft yourself when ready.`
    : `Rejected “${match.title}” (${match.id}).`;
}

const CONTEXT_LIBRARY: Array<{
  keys: string[];
  title: string;
  body: string;
}> = [
  {
    keys: ["pitch", "deck", "hacksgiving pitch"],
    title: "Pitch deck · Hacksgiving",
    body: [
      "## Pitch deck · Hacksgiving",
      "",
      "**Problem:** Founders drown in tabs — Stripe, Linear, GitHub, calendar — with no single operator.",
      "**Product:** Cofounder HQ on a **Fly.io Sprite** — chat-first agent with Sprites connectors.",
      "**Demo loop:** tick → metrics → Linear issues → never-merge fix PRs → briefing drafts you approve.",
      "**Ask:** Run the company from one Sprite; keys stay in the org; humans still merge and send.",
    ].join("\n"),
  },
  {
    keys: ["fly", "sprite runbook", "deploy", "runbook"],
    title: "Fly Sprite runbook",
    body: [
      "## Fly Sprite runbook",
      "",
      "1. `scripts/deploy-cofounder.sh` syncs `apps/cofounder` to the Sprite and recreates the HTTP service.",
      "2. Tick: `GET /tick?secret=…` (or **Run tick** in HQ). Secret must match `TICK_SECRET`.",
      "3. Grant GitHub / Linear / Apify connectors to the Sprite; set `MOCK_CONNECTORS=0` for live.",
      "4. Guardrail: agent opens PRs and never merges.",
    ].join("\n"),
  },
  {
    keys: ["settings", "connector id", "connector ids"],
    title: "SETTINGS · connector IDs",
    body: [
      "## SETTINGS · connector IDs",
      "",
      "Open **Settings** in HQ for Sprite name, live vs mock, and org connector cards (Apify, GitHub, Linear).",
      "Rescan after granting new Sprites connectors. Tick secret stays in the browser for `/tick` calls.",
    ].join("\n"),
  },
  {
    keys: ["brand", "visual", "logo"],
    title: "Brand kit",
    body: [
      "## Brand kit",
      "",
      "Mark: blue dual-ring `/logos/cofounder-mark.svg`. Accent `#2563eb`. Flat HQ surfaces, no purple.",
      "Copy tone: founder-direct, Hacksgiving + Fly.io Sprites front and center.",
    ].join("\n"),
  },
  {
    keys: ["financial", "mrr", "arr", "investor"],
    title: "Demo financials",
    body: [
      "## Demo financials",
      "",
      "Seeded Ripple metrics: MRR / ARR / churn / WAU from company state after a tick.",
      "Ask `@stripe show MRR` or open Essentials for the live snapshot used in investor drafts.",
    ].join("\n"),
  },
];

async function replyCofounder(
  message: string,
  tickAuthorized: boolean,
): Promise<BotReply> {
  const lower = message.toLowerCase();
  const actions: string[] = [];
  let state = loadState();

  if (/\buse context\b/.test(lower) || /\bcontext window\b/.test(lower)) {
    const hit =
      CONTEXT_LIBRARY.find((c) => c.keys.some((k) => lower.includes(k))) ||
      CONTEXT_LIBRARY[0];
    return {
      reply: hit.body,
      actions: ["context"],
      artifacts: [
        actionsArtifact("Context window", [
          { label: "Pitch deck", prompt: "@cofounder use context Pitch deck", primary: true },
          { label: "Fly runbook", prompt: "@cofounder use context Fly Sprite runbook" },
          { label: "Fix top issue", prompt: "@github open fix for top issue" },
        ]),
      ],
    };
  }

  if (/^(hi|hello|hey|yo)\b/.test(lower) || lower.includes("who are you")) {
    return {
      reply:
        "I’m @cofounder — a personal agent on a Fly Sprite. Specialist bots release artifacts (metrics, PRs, drafts), not just chat.",
      actions,
      artifacts: [
        checklistArtifact("Hacksgiving checklist", [
          { text: "Runs on a Sprite (cofounder + demo-app)", done: true },
          { text: "Uses Sprites connectors (gateway)", done: true },
          { text: "Agentic loop: metrics → Linear → PR → briefing", done: true },
          { text: "Never merges / never auto-sends", done: true },
        ]),
        actionsArtifact("Try", [
          { label: "Status", prompt: "status", primary: true },
          { label: "Run tick", prompt: "run tick" },
        ]),
      ],
    };
  }

  if (
    /\b(run|do|trigger|start)\b.*\b(tick|briefing)\b/.test(lower) ||
    lower === "tick" ||
    lower === "run tick" ||
    lower.includes("brief me")
  ) {
    if (!tickAuthorized) {
      return {
        reply:
          "I need a valid tick secret before running a tick. Paste it in the Tick secret field, then ask again.",
        actions: ["unauthorized_tick"],
      };
    }
    actions.push("tick");
    const result = await runTick();
    state = loadState();
    return {
      reply: `Tick complete — issues +${result.issuesCreated}, PRs +${result.prsOpened}, drafts +${result.draftsCreated}. Artifacts released into specialist threads.`,
      actions,
      artifacts: [
        briefingArtifact(result.briefing),
        metricsArtifact("Tick delta", [
          { label: "Issues +", value: String(result.issuesCreated) },
          { label: "PRs +", value: String(result.prsOpened) },
          { label: "Drafts +", value: String(result.draftsCreated) },
          {
            label: "Slack",
            value: result.slackPosted ? "posted" : "skipped",
            tone: result.slackPosted ? "ok" : "muted",
          },
        ]),
      ],
    };
  }

  if (/\b(mrr|arr|churn|metrics|wau|downloads|numbers|stats)\b/.test(lower)) {
    actions.push("metrics");
    const m = state.latestMetrics;
    if (!m) {
      return {
        reply: "No metrics yet. Say “run tick”, or ask @stripe / @posthog after a tick.",
        actions,
      };
    }
    return {
      reply: formatMetricsReport(m, state.previousMetrics),
      actions,
      artifacts: [
        metricsArtifact("Live metrics", [
          { label: "MRR", value: money(m.mrr), tone: "ok" },
          { label: "ARR", value: money(m.arr) },
          {
            label: "Churn",
            value: `${(m.churnLogo * 100).toFixed(1)}%`,
            tone: "warn",
          },
          { label: "WAU", value: String(m.wau) },
          { label: "Downloads 24h", value: String(m.downloads24h) },
          {
            label: "Exceptions",
            value: String(m.exceptionsNew),
            tone: m.exceptionsNew ? "bad" : "ok",
          },
        ]),
        funnelArtifact("Checkout funnel", [
          { label: "Landing", value: m.funnel.landing },
          { label: "Checkout", value: m.funnel.checkoutStarted },
          { label: "Paid", value: m.funnel.checkoutCompleted },
        ]),
      ],
    };
  }

  if (/\b(board|kanban|pipeline|conversion)\b/.test(lower)) {
    actions.push("board");
    const board = buildBoard(state);
    return {
      reply: board
        .map(
          (col) =>
            `**${col.label}** (${col.cards.length})\n` +
            (col.cards.length
              ? col.cards
                  .map(
                    (c) =>
                      `• ${c.identifier || c.linearId}: ${c.title}${c.prNumber ? ` · PR #${c.prNumber}` : ""}`,
                  )
                  .join("\n")
              : "• —"),
        )
        .join("\n\n"),
      actions,
      artifacts: [
        checklistArtifact(
          "Execution board",
          board.flatMap((col) =>
            col.cards.slice(0, 2).map((c) => ({
              text: `[${col.label}] ${c.identifier || c.linearId}`,
              done: col.id === "done",
            })),
          ),
        ),
      ],
    };
  }

  if (/\b(note|granola|meeting note)\b/.test(lower)) {
    return replyNotes(message);
  }

  if (/\b(broke|broken|crash|exception|issue)\b/.test(lower)) {
    actions.push("issues");
    if (!state.issues.length) {
      return {
        reply:
          "No tracked issues yet. Trigger the planted crash on Ripple, then run a tick — or open @linear.",
        actions,
      };
    }
    return {
      reply: [
        `## What broke`,
        "",
        `Tracking **${state.issues.length}** Linear issues:`,
        "",
        ...state.issues.slice(0, 8).map((i) => {
          const id = i.identifier || i.linearId;
          const st = i.stateName ? ` · ${i.stateName}` : "";
          return `- **${id}** — ${i.title}${st}`;
        }),
        state.issues.length > 8 ? `\n…and ${state.issues.length - 8} more in the board below.` : "",
        "",
        "Ask `@linear status on CF-101` for detail.",
      ]
        .filter(Boolean)
        .join("\n"),
      actions,
      artifacts: [issueListArtifact(state.issues)],
    };
  }

  if (/\b(pr|pull request|merge)\b/.test(lower)) {
    actions.push("prs");
    if (!state.prs.length) return { reply: "No open fix PRs yet. Try @github.", actions };
    return {
      reply: [
        "## Open pull requests",
        "",
        ...state.prs.map(
          (p) =>
            `- **#${p.number}** — ${p.title} · ${p.status.replaceAll("_", " ")} · merge blocked`,
        ),
        "",
        "I never merge. Dig in with `@github` or open a PR from the list below.",
      ].join("\n"),
      actions,
      artifacts: [prListArtifact(state.prs)],
    };
  }

  if (/\b(approve|reject)\b/.test(lower) || /\bdrafts?\b/.test(lower)) {
    actions.push("drafts");
    if (/\bapprove\b/.test(lower)) {
      const needle = /\binvestor\b/.test(lower)
        ? "investor"
        : /\bnewsletter\b/.test(lower)
          ? "newsletter"
          : "all";
      return { reply: decideDraft(state, needle, "approved"), actions };
    }
    if (/\breject\b/.test(lower)) {
      const needle = /\binvestor\b/.test(lower)
        ? "investor"
        : /\bnewsletter\b/.test(lower)
          ? "newsletter"
          : "all";
      return { reply: decideDraft(state, needle, "rejected"), actions };
    }
    const pending = state.drafts.filter((d) => d.status === "pending");
    if (!pending.length) return { reply: "No drafts waiting.", actions };
    return {
      reply:
        pending
          .map((d) => `• [${d.type}] ${d.title} (\`${d.id}\`)`)
          .join("\n") +
        "\n\nUse #investors for fundraising drafts, or say “approve newsletter”.",
      actions,
      artifacts: pending.map((d) =>
        draftArtifact({
          id: d.id,
          type: d.type,
          title: d.title,
          body: d.body,
          status: d.status,
        }),
      ),
    };
  }

  if (/\b(status|summary|standup|overview|what'?s up)\b/.test(lower)) {
    return summarize(state);
  }

  if (/\bbriefing\b/.test(lower)) {
    return {
      reply: state.lastBriefing || "No briefing yet — say “run tick”.",
      actions: ["briefing"],
      artifacts: state.lastBriefing
        ? [briefingArtifact(state.lastBriefing)]
        : undefined,
    };
  }

  const status = summarize(state);
  return {
    reply: `${status.reply}\n\nTry: “run tick”, “status”, or switch to @stripe / @posthog / @linear / @github / @slack / @cursor / #investors.`,
    actions,
    artifacts: status.artifacts,
  };
}

async function replyStripe(message: string): Promise<BotReply> {
  const state = loadState();
  const m = state.latestMetrics;
  const lower = message.toLowerCase();
  if (!m) {
    return {
      reply:
        "No Stripe snapshot yet. Ask @cofounder to “run tick” (uses Stripe connector or mock fixtures).",
      actions: ["need_tick"],
    };
  }
  const card = metricsArtifact("Stripe", [
    { label: "MRR", value: money(m.mrr), tone: "ok" },
    { label: "ARR", value: money(m.arr) },
    {
      label: "Logo churn",
      value: `${(m.churnLogo * 100).toFixed(1)}%`,
      tone: "warn",
    },
    {
      label: "Active / trial",
      value: `${m.subscribersActive} / ${m.subscribersTrialing}`,
    },
    { label: "Source", value: m.source, tone: "muted" },
  ]);
  if (/\bchurn\b/.test(lower)) {
    return {
      reply: `Logo churn (7d): ${(m.churnLogo * 100).toFixed(1)}%\nActive ${m.subscribersActive} · trialing ${m.subscribersTrialing}\nSource: ${m.source}`,
      actions: ["churn"],
      artifacts: [card],
    };
  }
  if (/\bsubscriber|customer|active\b/.test(lower)) {
    return {
      reply: `Subscribers: ${m.subscribersActive} active, ${m.subscribersTrialing} trialing.`,
      actions: ["subscribers"],
      artifacts: [card],
    };
  }
  if (/\barr\b/.test(lower)) {
    return {
      reply: `ARR (run rate) ${money(m.arr)} (= MRR ${money(m.mrr)} × 12). Demo / test-mode.`,
      actions: ["arr"],
      artifacts: [card],
    };
  }
  return {
    reply: [
      `MRR ${money(m.mrr)}`,
      `ARR (run rate) ${money(m.arr)}`,
      `Logo churn ${(m.churnLogo * 100).toFixed(1)}%`,
      `Active ${m.subscribersActive} · trialing ${m.subscribersTrialing}`,
      `Source: ${m.source}${MOCK ? " (MOCK_CONNECTORS)" : ""}`,
    ].join("\n"),
    actions: ["metrics"],
    artifacts: [
      card,
      connectorArtifact("Sprites connector", [
        { label: "Provider", value: "stripe" },
        { label: "Gateway", value: "api.sprites.dev" },
      ]),
    ],
  };
}

async function replyPosthog(message: string): Promise<BotReply> {
  const state = loadState();
  const m = state.latestMetrics;
  const lower = message.toLowerCase();
  if (!m) {
    return {
      reply: "No PostHog snapshot yet. Ask @cofounder to run a tick first.",
      actions: ["need_tick"],
    };
  }
  const funnel = funnelArtifact("Checkout funnel", [
    { label: "Landing", value: m.funnel.landing },
    { label: "Checkout started", value: m.funnel.checkoutStarted },
    { label: "Paid", value: m.funnel.checkoutCompleted },
  ]);
  if (/\bdownload\b/.test(lower)) {
    return {
      reply: `Downloads — 24h: ${m.downloads24h} · 7d: ${m.downloads7d}`,
      actions: ["downloads"],
      artifacts: [
        metricsArtifact("Downloads", [
          { label: "24h", value: String(m.downloads24h) },
          { label: "7d", value: String(m.downloads7d) },
        ]),
      ],
    };
  }
  if (/\b(wau|dau|mau|active)\b/.test(lower)) {
    return {
      reply: `DAU ${m.dau} · WAU ${m.wau} · MAU ${m.mau}`,
      actions: ["active_users"],
      artifacts: [
        metricsArtifact("Active users", [
          { label: "DAU", value: String(m.dau) },
          { label: "WAU", value: String(m.wau), tone: "ok" },
          { label: "MAU", value: String(m.mau) },
        ]),
      ],
    };
  }
  if (/\b(exception|crash|error|broke)\b/.test(lower)) {
    return {
      reply: [
        "## Product health",
        "",
        `- **New exceptions:** ${m.exceptionsNew}`,
        `- **Rage clicks:** ${m.rageClicks}`,
        "",
        "Open `@linear` for filed issues.",
      ].join("\n"),
      actions: ["exceptions"],
      artifacts: [
        metricsArtifact("Errors", [
          {
            label: "Exceptions",
            value: String(m.exceptionsNew),
            tone: "bad",
          },
          { label: "Rage clicks", value: String(m.rageClicks), tone: "warn" },
        ]),
        ...(state.issues.length ? [issueListArtifact(state.issues.slice(0, 5))] : []),
      ],
    };
  }
  if (/\bfunnel|checkout\b/.test(lower)) {
    return {
      reply: `Funnel: landing ${m.funnel.landing} → checkout ${m.funnel.checkoutStarted} → paid ${m.funnel.checkoutCompleted}`,
      actions: ["funnel"],
      artifacts: [funnel],
    };
  }
  return {
    reply: [
      `Downloads 24h/7d: ${m.downloads24h} / ${m.downloads7d}`,
      `DAU ${m.dau} · WAU ${m.wau} · MAU ${m.mau}`,
      `Exceptions ${m.exceptionsNew} · rage clicks ${m.rageClicks}`,
      `Funnel ${m.funnel.landing} → ${m.funnel.checkoutStarted} → ${m.funnel.checkoutCompleted}`,
    ].join("\n"),
    actions: ["product"],
    artifacts: [
      metricsArtifact("PostHog product", [
        { label: "Downloads 24h", value: String(m.downloads24h) },
        { label: "WAU", value: String(m.wau), tone: "ok" },
        {
          label: "Exceptions",
          value: String(m.exceptionsNew),
          tone: m.exceptionsNew ? "bad" : "ok",
        },
      ]),
      funnel,
    ],
  };
}

async function replyLinear(_message: string): Promise<BotReply> {
  const state = loadState();
  if (!state.issues.length) {
    return {
      reply:
        "## Linear\n\nNo issues tracked yet. Trigger Ripple’s planted crash, then ask `@cofounder` to **run tick**.",
      actions: ["empty"],
    };
  }
  const open = state.issues.filter((i) => {
    const st = (i.stateName || i.state || "").toLowerCase();
    return !st.includes("done") && !st.includes("canceled") && !st.includes("cancelled");
  });
  const list = open.length ? open : state.issues;
  return {
    reply: [
      `## Linear · ${list.length} issue${list.length === 1 ? "" : "s"}`,
      "",
      "Here’s the current backlog:",
      "",
      ...list.map((i) => {
        const id = i.identifier || i.linearId;
        const bits = [
          i.stateName || i.state,
          i.prUrl ? "PR linked" : null,
        ].filter(Boolean);
        return `- **${id}** — ${i.title}${bits.length ? ` · ${bits.join(" · ")}` : ""}`;
      }),
      "",
      "Ask `status on CF-101` for one issue, or tap a row below to open Linear.",
    ].join("\n"),
    actions: ["list"],
    artifacts: [issueListArtifact(list)],
  };
}

async function replyGithub(message: string): Promise<BotReply> {
  const state = loadState();
  const lower = message.toLowerCase();
  if (/\bmerge\b/.test(lower)) {
    return {
      reply:
        "GUARDRAIL: Cofounder never merges pull requests. Approve and merge manually on GitHub.",
      actions: ["merge_blocked"],
      artifacts: [
        checklistArtifact("Never-merge", [
          { text: "Open PR via GitHub Sprites connector", done: true },
          { text: "Merge without human approval", done: false },
        ]),
      ],
    };
  }

  const fixMatch =
    lower.match(/\b(?:open\s+)?fix(?:\s+for)?\s+(cf[- ]?\d+)\b/i) ||
    lower.match(/\bfix\s+top\s+issue\b/i);
  if (fixMatch || /\bopen fix\b/.test(lower)) {
    const needle = (fixMatch?.[1] || "").replace(/\s+/g, "").toUpperCase();
    const issue =
      state.issues.find((i) => {
        const id = String(i.identifier || i.linearId || "").toUpperCase();
        return needle ? id.includes(needle.replace("CF", "CF-").replace("CF--", "CF-")) || id.replace("-", "") === needle.replace("-", "") : false;
      }) ||
      state.issues.find((i) => {
        const st = String(i.stateName || i.state || "").toLowerCase();
        return !st.includes("done") && !st.includes("cancel");
      }) ||
      state.issues[0];
    if (!issue) {
      return {
        reply:
          "## Fix on Fly\n\nNo Linear issues yet. Run a tick on the Sprite first, then ask me to open a fix.",
        actions: ["empty"],
      };
    }
    const id = issue.identifier || issue.linearId;
    const existing = state.prs.find(
      (p) =>
        String(p.linearId || "").toUpperCase() === String(id).toUpperCase() ||
        p.title.toLowerCase().includes(String(id).toLowerCase()),
    );
    return {
      reply: [
        `## Fix ${id} · Fly Sprite`,
        "",
        `**Issue:** ${issue.title}`,
        issue.url ? `Linear: ${issue.url}` : null,
        "",
        existing
          ? `A fix PR is already open: **#${existing.number}** — ${existing.title}. I never merge — review on GitHub, then merge yourself.`
          : "I’ll open a **never-merge** fix PR via the GitHub Sprites connector (demo records the intent + links Linear).",
        "",
        "### Next steps",
        "1. Confirm the bug on the Sprite / product",
        "2. Ask `@cursor what should I fix?` for a coding brief",
        "3. Open/review the PR on GitHub — human merges only",
      ]
        .filter(Boolean)
        .join("\n"),
      actions: ["fix"],
      artifacts: [
        checklistArtifact(`Fix ${id}`, [
          { text: `Triage ${id} on Linear`, done: true },
          { text: "Draft fix on the Sprite via connectors", done: !!existing },
          { text: existing ? `Review PR #${existing.number}` : "Open never-merge fix PR", done: false },
          { text: "Human merges on GitHub", done: false },
        ]),
        ...(existing
          ? [
              prArtifact({
                number: existing.number,
                title: existing.title,
                url: existing.url,
                status: existing.status,
                linearId: existing.linearId,
              }),
            ]
          : [
              issueArtifact({
                title: issue.title,
                linearId: String(id),
                url: issue.url,
                prUrl: issue.prUrl,
              }),
            ]),
        actionsArtifact("Hacksgiving actions", [
          {
            label: existing ? "Ask @cursor for brief" : "Ask @cursor what should I fix?",
            prompt: "@cursor what should I fix?",
            primary: true,
          },
          { label: "List PRs", prompt: "@github open PRs" },
        ]),
      ],
    };
  }

  if (!state.prs.length) {
    const openIssues = state.issues.filter((i) => {
      const st = String(i.stateName || i.state || "").toLowerCase();
      return !st.includes("done") && !st.includes("cancel");
    });
    return {
      reply: [
        "## GitHub · no open PRs yet",
        "",
        "After a tick with product exceptions I’ll open a never-merge fix PR.",
        openIssues.length
          ? `You have **${openIssues.length}** open Linear issue${openIssues.length === 1 ? "" : "s"} — pick one below to drive a fix.`
          : "Refresh company data first, then ask me to open a fix.",
      ].join("\n"),
      actions: ["empty"],
      artifacts: [
        actionsArtifact("Open a fix", [
          {
            label: "Fix top issue",
            prompt: "@github open fix for top issue",
            primary: true,
          },
          { label: "List Linear issues", prompt: "@linear list open issues" },
          { label: "Refresh company data", prompt: "run tick" },
        ]),
        ...(openIssues.length ? [issueListArtifact(openIssues.slice(0, 5))] : []),
      ],
    };
  }
  return {
    reply: [
      `## GitHub · ${state.prs.length} open PR${state.prs.length === 1 ? "" : "s"}`,
      "",
      ...state.prs.map(
        (p) =>
          `- **#${p.number}** — ${p.title} · ${String(p.status).replaceAll("_", " ")} · merge blocked`,
      ),
      "",
      "Tap a row to open on GitHub, or **Fix this** on an issue. Say **try merge** anytime — I will refuse.",
    ].join("\n"),
    actions: ["list"],
    artifacts: [
      prListArtifact(state.prs),
      actionsArtifact("Next", [
        {
          label: "Open fix for top issue",
          prompt: "@github open fix for top issue",
          primary: true,
        },
        { label: "Try merge (blocked)", prompt: "@github try merge" },
        { label: "Linear issues", prompt: "@linear list open issues" },
      ]),
    ],
  };
}

async function replySlack(message: string): Promise<{ reply: string; actions: string[] }> {
  const state = loadState();
  const lower = message.toLowerCase();
  if (/\bpost\b/.test(lower) && state.lastBriefing) {
    // Re-log mock post; live uses connector via tick path
    console.log("[slack bot] briefing preview posted");
    return {
      reply:
        "Briefing queued to Slack" +
        (MOCK ? " (mock — no external send)." : ".") +
        "\n\n" +
        state.lastBriefing.slice(0, 1200),
      actions: ["post"],
    };
  }
  return {
    reply: state.lastBriefing
      ? `Last briefing on file:\n\n${state.lastBriefing}`
      : "No briefing yet. Ask @cofounder to run a tick — I deliver it to Slack.",
    actions: ["briefing"],
  };
}

async function replyCursor(message: string): Promise<{ reply: string; actions: string[] }> {
  const state = loadState();
  const lower = message.toLowerCase();
  const latestIssue = state.issues[state.issues.length - 1];
  const latestPr = state.prs[state.prs.length - 1];

  if (/\b(fix|broken|crash|should)\b/.test(lower) || lower.includes("what")) {
    return {
      reply: [
        "Coding brief for Cursor:",
        latestIssue
          ? `1. Priority bug: ${latestIssue.title}`
          : "1. No open product exceptions — plant the Ripple crash + run tick for a demo signal.",
        latestPr
          ? `2. Existing fix PR (do not merge via agent): ${latestPr.url}`
          : "2. Open a fix PR via @github after the tick.",
        "3. Guardrail: never merge; never push secrets into Sprite env — connectors only.",
        "4. Optional: pair Nomo on a Mac (`npx nomo-ai --cursor`) to watch this Cursor session from your phone.",
      ].join("\n"),
      actions: ["brief"],
    };
  }

  return {
    reply: [
      "I’m the Cursor handoff bot — text me what you want coded, and I’ll turn state into a brief.",
      latestIssue ? `Tracked issue: ${latestIssue.title}` : "No Linear issues yet.",
      latestPr ? `Open PR: #${latestPr.number} ${latestPr.url}` : "No PRs yet.",
      "",
      "Try: “what should I fix?” or “open PR brief”.",
    ].join("\n"),
    actions: ["status"],
  };
}

async function replyLinkedIn(
  message: string,
): Promise<{ reply: string; actions: string[] }> {
  const lower = message.toLowerCase();
  let state = loadState();

  if (/\bapprove\b/.test(lower)) {
    return {
      reply: decideDraft(state, "linkedin", "approved", undefined),
      actions: ["approve"],
    };
  }
  if (/\breject\b/.test(lower)) {
    return {
      reply: decideDraft(state, "linkedin", "rejected", undefined),
      actions: ["reject"],
    };
  }

  if (/\bleads?\b/.test(lower) || /\bcontacts?\b/.test(lower)) {
    return {
      reply: [
        "Outreach CRM — sample leads (Apify LinkedIn enrich next):",
        "",
        "1. Emma Johansson · Nordic Soft AB · LinkedIn · HOT · 9/10",
        "2. Ethan Wilson · Travel Ventures · Website · OPEN · 6/10",
        "3. Ava Chen · Lattice Labs · X · NEW · 8/10",
        "",
        "Say “draft post” for a founder update, or open Today → Leads on the desk.",
      ].join("\n"),
      actions: ["leads"],
    };
  }

  if (/\b(draft|write|create|post|update)\b/.test(lower) || lower === "draft post") {
    let metrics = state.latestMetrics;
    if (!metrics) {
      const collected = await collectMetrics();
      metrics = collected.snapshot;
      state.latestMetrics = metrics;
      saveState(state);
      state = loadState();
    }
    const draft = {
      id: uid("draft"),
      type: "linkedin_post" as const,
      title: "LinkedIn — founder update",
      body: [
        "Building in public this week:",
        "",
        `Ripple is at ${money(metrics.mrr)} MRR (${money(metrics.arr)} ARR run rate).`,
        `WAU ${metrics.wau}. Downloads (7d) ${metrics.downloads7d}.`,
        metrics.exceptionsNew
          ? `We caught ${metrics.exceptionsNew} new exception(s) — cofounder filed Linear + opened a fix PR (I still merge by hand).`
          : "Product health quiet this week.",
        "",
        "Shipping with a personal founder agent on Fly.io Sprites.",
        "",
        "[DRAFT — not published to LinkedIn]",
      ].join("\n"),
      status: "pending" as const,
      createdAt: new Date().toISOString(),
    };
    // Replace prior pending LinkedIn drafts
    state.drafts = state.drafts.filter(
      (d) => !(d.type === "linkedin_post" && d.status === "pending"),
    );
    state.drafts.push(draft);
    saveState(state);
    return {
      reply: [
        "Draft LinkedIn post (pending approval):",
        "",
        draft.body,
        "",
        "Say “approve post” to log approval — I never publish to LinkedIn for you.",
      ].join("\n"),
      actions: ["draft"],
    };
  }

  const pending = state.drafts.filter(
    (d) => d.type === "linkedin_post" && d.status === "pending",
  );
  const latest = state.drafts.filter((d) => d.type === "linkedin_post").slice(-1)[0];
  if (pending[0] || latest) {
    const d = pending[0] || latest;
    return {
      reply: `${d.status === "pending" ? "Pending" : "Latest"} LinkedIn draft:\n\n${d.body}\n\nCommands: draft post · approve post · reject post`,
      actions: ["show"],
    };
  }
  return {
    reply:
      "No LinkedIn drafts yet. Say “draft post” and I’ll write one from live metrics. I never auto-publish.",
    actions: ["empty"],
  };
}

async function replyEmail(
  message: string,
): Promise<{ reply: string; actions: string[] }> {
  const lower = message.toLowerCase();
  let state = loadState();

  if (/\binbox\b/.test(lower) || /\bstatus\b/.test(lower) || lower === "list") {
    const pending = state.drafts.filter((d) => d.status === "pending");
    if (!pending.length) {
      return {
        reply:
          "Inbox clear — no drafts waiting. Try “draft investor email” or “draft newsletter”.",
        actions: ["inbox"],
      };
    }
    return {
      reply:
        "Pending outbound (tick never sends):\n" +
        pending
          .map(
            (d) =>
              `• [${d.type}] ${d.title} (\`${d.id}\`) — ${d.createdAt.slice(0, 10)}`,
          )
          .join("\n") +
        "\n\nApprove, then `send to you@domain.com` through the Resend connector.",
      actions: ["inbox"],
    };
  }

  if (/\bapprove\b/.test(lower)) {
    const needle = /\binvestor\b/.test(lower)
      ? "investor"
      : /\bnewsletter\b/.test(lower)
        ? "newsletter"
        : /\blinkedin|post\b/.test(lower)
          ? "linkedin"
          : "all";
    const live = resendConfigured();
    return {
      reply:
        decideDraft(state, needle, "approved") +
        (live
          ? "\n\nResend connector is live. Say `send to you@domain.com` to deliver through Sprites → Resend (never from a tick)."
          : "\n\nResend not connected yet. Add it in Sprites → Connectors, grant `cofounder`, then `send to …`."),
      actions: ["approve"],
    };
  }
  if (/\breject\b/.test(lower)) {
    const needle = /\binvestor\b/.test(lower)
      ? "investor"
      : /\bnewsletter\b/.test(lower)
        ? "newsletter"
        : "all";
    return {
      reply: decideDraft(state, needle, "rejected"),
      actions: ["reject"],
    };
  }

  const sendMatch = lower.match(
    /\bsend(?:\s+(?:it|mail|email|newsletter|update))?\s+to\s+([^\s,;]+@[^\s,;]+)/i,
  );
  if (sendMatch || (/^\s*send\b/.test(lower) && /@/.test(message))) {
    const to =
      sendMatch?.[1] ||
      (message.match(/[^\s,;]+@[^\s,;]+/) || [])[0] ||
      process.env.RESEND_TO ||
      "";
    if (!to) {
      return {
        reply: "Who should I send to? Example: `send to delivered@resend.dev`",
        actions: ["send_need_to"],
      };
    }
    const needle = /\bnewsletter\b/.test(lower)
      ? "newsletter"
      : /\binvestor\b/.test(lower)
        ? "investor"
        : "all";
    const draft =
      state.drafts
        .filter((d) => d.status === "approved")
        .filter((d) =>
          needle === "newsletter"
            ? d.type === "newsletter"
            : needle === "investor"
              ? d.type === "investor_update"
              : d.type === "newsletter" || d.type === "investor_update",
        )
        .slice(-1)[0] ||
      state.drafts
        .filter(
          (d) =>
            d.status === "approved" &&
            (d.type === "newsletter" || d.type === "investor_update"),
        )
        .slice(-1)[0];
    if (!draft) {
      return {
        reply:
          "No approved draft to send. Approve an investor or newsletter draft first, then `send to …`.",
        actions: ["send_no_draft"],
      };
    }
    const result = await sendApprovedDraft(draft, to);
    if (!result.ok) {
      return {
        reply: `Resend failed: ${result.error}`,
        actions: ["send_error"],
      };
    }
    return {
      reply: result.mock
        ? `Mock Resend OK → ${to}\nSubject: ${draft.title}\n(id ${result.id})\n\nConnect the Resend connector to send for real.`
        : `Sent via Resend → ${to}\nSubject: ${draft.title}\nMessage id: ${result.id || "ok"}`,
      actions: ["send"],
    };
  }

  if (/\binvestor\b/.test(lower) && /\b(draft|write|email)\b/.test(lower)) {
    return replyInvestors("draft update");
  }
  if (/\bnewsletter\b/.test(lower) && /\b(draft|write|email)\b/.test(lower)) {
    let metrics = state.latestMetrics;
    if (!metrics) {
      const collected = await collectMetrics();
      metrics = collected.snapshot;
      state.latestMetrics = metrics;
      saveState(state);
      state = loadState();
    }
    const created = ensureGrowthDrafts(state, metrics).filter(
      (d) => d.type === "newsletter",
    );
    if (created.length) {
      state.drafts.push(...created);
      saveState(state);
      state = loadState();
    }
    const letter = state.drafts
      .filter((d) => d.type === "newsletter")
      .slice(-1)[0];
    return {
      reply: letter
        ? `Newsletter draft (${letter.status}):\n\n${letter.body}\n\nSay “approve newsletter”, then “send to you@domain.com” via Resend.`
        : "Could not create newsletter draft.",
      actions: ["draft_newsletter"],
    };
  }

  return {
    reply: [
      "Resend control room for founder outbound (Sprites connector).",
      `Connector: ${resendConfigured() ? "live" : MOCK ? "mock" : "missing — add in dashboard"}`,
      "Commands: inbox · draft investor email · draft newsletter · approve investor · send to you@domain.com",
    ].join("\n"),
    actions: ["help"],
  };
}

async function replyInvestors(
  message: string,
): Promise<{ reply: string; actions: string[] }> {
  const lower = message.toLowerCase();
  let state = loadState();
  const actions: string[] = [];

  if (/\bapprove\b/.test(lower)) {
    actions.push("approve");
    return {
      reply: decideDraft(state, "investor", "approved", "investor_update"),
      actions,
    };
  }
  if (/\breject\b/.test(lower)) {
    actions.push("reject");
    return {
      reply: decideDraft(state, "investor", "rejected", "investor_update"),
      actions,
    };
  }

  if (/\b(draft|write|create|new)\b/.test(lower) || /\bupdate\b/.test(lower)) {
    actions.push("draft");
    let metrics = state.latestMetrics;
    if (!metrics) {
      const collected = await collectMetrics();
      metrics = collected.snapshot;
      state.latestMetrics = metrics;
      saveState(state);
    }
    // Force a fresh investor draft by clearing pending investor ones? Better: add if none pending
    const created = ensureGrowthDrafts(state, metrics).filter(
      (d) => d.type === "investor_update",
    );
    if (created.length) {
      state.drafts.push(...created);
      saveState(state);
    }
    state = loadState();
    const inv = state.drafts
      .filter((d) => d.type === "investor_update")
      .slice(-1)[0];
    if (!inv) {
      return { reply: "Could not create an investor draft.", actions };
    }
    return {
      reply: [
        `Investor update draft (${inv.status}):`,
        "",
        inv.body,
        "",
        inv.status === "pending"
          ? "Say “approve investor” to log approval (I still never send), or “reject investor”."
          : `Status: ${inv.status}`,
      ].join("\n"),
      actions,
    };
  }

  const pending = state.drafts.filter(
    (d) => d.type === "investor_update" && d.status === "pending",
  );
  const latest = state.drafts.filter((d) => d.type === "investor_update").slice(-1)[0];
  if (pending.length || latest) {
    const d = pending[0] || latest;
    return {
      reply: [
        `${d.status === "pending" ? "Pending" : "Latest"} investor update:`,
        "",
        d.body,
        "",
        d.status === "pending"
          ? "Commands: “approve investor” · “reject investor” · “draft update”"
          : "Say “draft update” for a fresh one.",
      ].join("\n"),
      actions: ["show"],
    };
  }

  return {
    reply:
      "No investor updates yet. Say “draft update” — I’ll write one from the latest metrics. I never email investors without your manual send.",
    actions: ["empty"],
  };
}

async function routeBot(
  bot: BotDef,
  message: string,
  tickAuthorized: boolean,
): Promise<BotReply> {
  switch (bot.id) {
    case "stripe":
      return replyStripe(message);
    case "posthog":
      return replyPosthog(message);
    case "linear":
      return replyLinear(message);
    case "github":
      return replyGithub(message);
    case "slack":
      return replySlack(message);
    case "cursor":
      return replyCursor(message);
    case "linkedin":
      return replyLinkedIn(message);
    case "email":
      return replyEmail(message);
    case "calendar":
      return replyCalendar(message);
    case "notes":
      return replyNotes(message);
    case "investors":
      return replyInvestors(message);
    case "tiktok":
      return replyMarketingStub(
        "TikTok",
        "clockworks/tiktok-scraper",
        message,
        "trend watch",
      );
    case "twitter":
      return replyMarketingStub(
        "X",
        "apidojo/tweet-scraper",
        message,
        "listen",
      );
    case "cofounder":
    default:
      return replyCofounder(message, tickAuthorized);
  }
}

function replyMarketingStub(
  name: string,
  actor: string,
  message: string,
  primaryHint: string,
): BotReply {
  const lower = message.toLowerCase();
  if (/\bstatus\b/.test(lower)) {
    return {
      reply: `${name} is wired in the Marketing alley. Live Apify runs (${actor}) land next — until then I keep drafts offline so nothing posts without you.`,
      actions: ["status"],
    };
  }
  if (/\b(trend|listen|hook|angle|content)\b/.test(lower)) {
    return {
      reply: `Noted. I’ll treat “${primaryHint}” as the brief once Apify is connected. For now, draft content still goes through @linkedin / @email with your approval.`,
      actions: ["stub"],
    };
  }
  return {
    reply: `${name} marketing bot (Apify ${actor}). Say “${primaryHint}” or “status”. I never auto-post.`,
    actions: ["welcome"],
  };
}

async function replyNotes(message: string): Promise<BotReply> {
  const lower = message.toLowerCase();
  const notes = listNotes();
  const actions = ["notes"];

  if (!notes.length) {
    return {
      reply: granolaConfigured()
        ? "No Granola notes yet. After your next summarized meeting, they’ll show here (or hit a tick to sync)."
        : "Demo notes aren’t loaded. Run a tick / refresh seed — or set GRANOLA_API_KEY for live Granola.",
      actions,
      artifacts: [
        connectorArtifact("Granola", [
          {
            label: "API",
            value: granolaConfigured() ? "live" : "seed / missing key",
            tone: granolaConfigured() ? "ok" : "muted",
          },
        ]),
      ],
    };
  }

  let picked = notes[0];
  if (/\bacme\b/.test(lower)) {
    picked = notes.find((n) => /acme/i.test(n.title)) || picked;
  }
  if (/\baction/.test(lower)) {
    return {
      reply: `Action items from “${picked.title}”:\n\n${picked.summary}`,
      actions: [...actions, "actions"],
      artifacts: [
        checklistArtifact(picked.title, [
          { text: picked.summary.slice(0, 120), done: false },
          { text: "Follow up in Linear / inbox", done: false },
        ]),
        actionsArtifact("Next", [
          { label: "Latest notes", prompt: "latest notes", primary: true },
          { label: "Open board", prompt: "show board" },
        ]),
      ],
    };
  }

  if (/\blast|latest|summar|note/.test(lower) || lower.length < 24) {
    return {
      reply: `**${picked.title}**\n${picked.meetingAt ? formatWhen(picked.meetingAt) + "\n\n" : "\n"}${picked.summary}${picked.url ? `\n\n${picked.url}` : ""}`,
      actions,
      artifacts: [
        connectorArtifact("Meeting note", [
          { label: "Source", value: picked.source, tone: "ok" },
          {
            label: "When",
            value: picked.meetingAt ? formatWhen(picked.meetingAt) : "—",
          },
          {
            label: "Attendees",
            value: (picked.attendees || []).join(", ") || "—",
          },
        ]),
        actionsArtifact("Next", [
          { label: "Action items", prompt: "action items", primary: true },
          { label: "Today’s agenda", prompt: "today" },
        ]),
      ],
    };
  }

  return {
    reply: notes
      .slice(0, 5)
      .map(
        (n) =>
          `• ${n.title}${n.meetingAt ? ` (${formatWhen(n.meetingAt)})` : ""} — ${(n.summary || "").slice(0, 100)}…`,
      )
      .join("\n"),
    actions,
  };
}

async function replyCalendar(message: string): Promise<BotReply> {
  const lower = message.toLowerCase().trim();

  if (/\bsync\b|\bpull\b|\bgoogle\b/.test(lower)) {
    const remote = await tryPullGoogleCalendar();
    if (!remote.length) {
      return {
        reply: calendarLive()
          ? "No Google events in the next 7 days (or pull failed). Sprite agenda still works."
          : "Google Calendar not connected. Add a Custom API connector → Google Calendar v3, set CALENDAR_CONNECTION_ID + GOOGLE_CALENDAR_ID, grant cofounder. Meanwhile I keep a Sprite-local agenda.",
        actions: ["sync"],
        artifacts: [
          connectorArtifact("Calendar connector", [
            {
              label: "Sprite agenda",
              value: "always on",
              tone: "ok",
            },
            {
              label: "Google Custom API",
              value: calendarLive() ? "live" : "not connected",
              tone: calendarLive() ? "ok" : "warn",
            },
          ]),
        ],
      };
    }
    return {
      reply: `Pulled ${remote.length} Google event(s). Showing next week:`,
      actions: ["sync"],
      artifacts: [agendaArtifact("Google Calendar", remote, "via Sprites Custom API")],
    };
  }

  const parsed = parseScheduleCommand(message);
  if (parsed) {
    const { event, conflicts } = scheduleEvent({
      title: parsed.title,
      start: parsed.start.toISOString(),
      end: parsed.end.toISOString(),
      where: parsed.where,
    });
    return {
      reply: conflicts.length
        ? `Booked “${event.title}” at ${formatWhen(event.start)} — but ${conflicts.length} conflict(s) overlap.`
        : `Booked “${event.title}” · ${formatWhen(event.start)} → ${formatWhen(event.end)}${event.where ? ` @ ${event.where}` : ""}.`,
      actions: ["schedule"],
      artifacts: [
        agendaArtifact("Scheduled", [event]),
        ...(conflicts.length
          ? [
              agendaArtifact(
                "Conflicts",
                conflicts,
                "Overlapping events on your Sprite agenda",
              ),
            ]
          : []),
        actionsArtifact("Next", [
          { label: "Today", prompt: "today" },
          { label: "This week", prompt: "this week", primary: true },
        ]),
      ],
    };
  }

  if (/\bcancel\b|\bdelete\b|\bremove\b/.test(lower)) {
    const needle = message
      .replace(/^(please\s+)?(cancel|delete|remove)\s+/i, "")
      .trim();
    const canceled = cancelEvent(needle || "meeting");
    if (!canceled) {
      return {
        reply: `Couldn't find an event matching “${needle}”. Try “this week” then cancel by title.`,
        actions: ["cancel_miss"],
      };
    }
    return {
      reply: `Canceled “${canceled.title}” (${formatWhen(canceled.start)}).`,
      actions: ["cancel"],
      artifacts: [agendaArtifact("Canceled", [canceled])],
    };
  }

  if (/\bconflict/.test(lower)) {
    const week = listEvents("week");
    const conflicts: typeof week = [];
    for (let i = 0; i < week.length; i++) {
      for (let j = i + 1; j < week.length; j++) {
        const a = week[i];
        const b = week[j];
        if (
          new Date(a.start).getTime() < new Date(b.end).getTime() &&
          new Date(a.end).getTime() > new Date(b.start).getTime()
        ) {
          if (!conflicts.find((c) => c.id === a.id)) conflicts.push(a);
          if (!conflicts.find((c) => c.id === b.id)) conflicts.push(b);
        }
      }
    }
    // also check open windows against each other via helper
    void findConflicts;
    return {
      reply: conflicts.length
        ? `Found ${conflicts.length} events involved in overlaps this week.`
        : "No conflicts on the Sprite agenda this week.",
      actions: ["conflicts"],
      artifacts: [agendaArtifact("Conflicts", conflicts.length ? conflicts : week.slice(0, 3))],
    };
  }

  if (/\btoday\b/.test(lower) || lower === "agenda") {
    const events = listEvents("today");
    return {
      reply: events.length
        ? `Today: ${events.length} event${events.length === 1 ? "" : "s"}.`
        : "Nothing on the calendar today. Say “schedule …” to book something.",
      actions: ["today"],
      artifacts: [
        agendaArtifact("Today", events),
        actionsArtifact("Manage", [
          { label: "This week", prompt: "this week" },
          {
            label: "Schedule call",
            prompt: "schedule founder sync tomorrow 2pm",
            primary: true,
          },
        ]),
      ],
    };
  }

  if (/\bweek\b|\bupcoming\b|\bagenda\b|\blist\b/.test(lower) || !lower) {
    const events = listEvents("week");
    return {
      reply: events.length
        ? `This week: ${events.length} event${events.length === 1 ? "" : "s"} on your Sprite agenda.`
        : "Week looks clear. Try “schedule investor sync tomorrow 10am”.",
      actions: ["week"],
      artifacts: [
        agendaArtifact("This week", events),
        connectorArtifact("Calendar", [
          {
            label: "Source",
            value: calendarLive() ? "Sprite + Google" : "Sprite-local",
          },
          {
            label: "Google Custom API",
            value: calendarLive() ? "connected" : "optional",
            tone: calendarLive() ? "ok" : "muted",
          },
        ]),
      ],
    };
  }

  return {
    reply: [
      "Calendar agent — your schedule as a dedicated chat.",
      "Commands: today · this week · schedule <title> tomorrow 10am · cancel <title> · conflicts · sync",
    ].join("\n"),
    actions: ["help"],
    artifacts: [
      actionsArtifact("Quick", [
        { label: "Today", prompt: "today", primary: true },
        { label: "This week", prompt: "this week" },
        { label: "Book 1:1", prompt: "schedule investor sync tomorrow 10am" },
      ]),
    ],
  };
}

async function llmReply(
  bot: BotDef,
  messages: ChatMessage[],
  state: AgentState,
): Promise<string> {
  const provider = llmProvider();
  if (!provider) {
    throw new Error("No LLM connector configured (expected Ollama)");
  }

  const system: ChatMessage = {
    role: "system",
    content: [
      `You are the ${bot.name} bot (${bot.handle}) inside Cofounder in a Box.`,
      bot.welcome,
      "You run on a Fly.io Sprite. AI calls go through the Ollama Sprites connector (keys never on the Sprite).",
      "Hard rules: never merge PRs; never auto-send newsletter/investor email; approval only logs intent; Resend send is explicit.",
      "Be concise. Prefer numbers from state. When useful, suggest concrete next commands.",
      "State JSON:",
      JSON.stringify(
        {
          bot: bot.id,
          provider,
          lastTickAt: state.lastTickAt,
          latestMetrics: state.latestMetrics,
          issues: state.issues,
          prs: state.prs,
          drafts: state.drafts.map((d) => ({
            id: d.id,
            type: d.type,
            title: d.title,
            status: d.status,
          })),
        },
        null,
        2,
      ),
    ].join("\n"),
  };

  // Ollama Cloud via Sprites gateway — OpenAI-compatible /v1/chat/completions.
  // OpenRouter uses /api/v1/...; OpenAI uses /v1/...
  const path =
    provider === "openrouter"
      ? "/api/v1/chat/completions"
      : "/v1/chat/completions";
  const model =
    provider === "ollama"
      ? process.env.OLLAMA_MODEL || "glm-5.3"
      : provider === "openai"
        ? process.env.OPENAI_MODEL || "gpt-4o-mini"
        : process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini";

  const data = await gatewayJson<{
    choices?: Array<{ message?: { content?: string } }>;
  }>(provider, path, {
    method: "POST",
    body: JSON.stringify({
      model,
      messages: [system, ...messages.filter((m) => m.role !== "system")],
    }),
  });

  return (
    data.choices?.[0]?.message?.content?.trim() ||
    "Empty model response — try again."
  );
}

export function getThread(botId: string, topicId = "general"): ThreadMessage[] {
  const before = loadState();
  const seeded = ensureDemoSeed(before);
  if ((seeded.demoSeedVersion || 0) !== (before.demoSeedVersion || 0)) {
    saveState(seeded);
  }
  const state = loadState();
  const key = threadKey(botId, topicId);
  if (state.threads[key]?.length) return state.threads[key];
  // Legacy: messages stored under bare botId
  if (topicId === "general" && state.threads[botId]?.length) {
    return state.threads[botId];
  }
  return [];
}

export async function handleChat(opts: {
  message: string;
  botId?: string;
  topicId?: string;
  history?: ChatMessage[];
  tickSecret?: string;
  tickAuthorized?: boolean;
}): Promise<ChatResult> {
  const bot = getBot(opts.botId);
  const topic = getTopic(bot, opts.topicId);
  const message = String(opts.message || "").trim();
  let state = ensureDemoSeed(loadState());
  saveState(state);
  state = loadState();

  if (!message) {
    return {
      reply: `Say something in ${bot.handle} / ${topic.label}.`,
      actions: [],
      state,
      botId: bot.id,
      topicId: topic.id,
      thread: getThread(bot.id, topic.id),
    };
  }

  const at = new Date().toISOString();
  appendThread(state, bot.id, topic.id, [
    { role: "user", name: "You", body: message, at },
  ]);

  // Prefer topic hint as a soft command seed when the message is very short.
  const effectiveMessage =
    message.length < 3 && topic.hint ? topic.hint : message;

  const lower = effectiveMessage.toLowerCase();
  const isSpecialist = bot.id !== "cofounder";
  const isCommand =
    /\b(run tick|tick|approve|reject|mrr|arr|churn|metrics|status|what broke|show drafts|show board|board|briefing|downloads|wau|subscribers|list|merge|draft|inbox|post|notes|granola|meeting|pr|prs|pull requests?|issue|issues|fix|open fix)\b/.test(
      lower,
    ) ||
    /^(hi|hello|hey)\b/.test(lower) ||
    /(?:^|\s)[@#][\w.-]+/.test(effectiveMessage);

  let reply: string;
  let actions: string[];
  let artifacts: Artifact[] | undefined;

  // Specialists + @commands stay deterministic (artifacts). LLM only for free-form @cofounder.
  if (MOCK || isSpecialist || isCommand || !llmProvider()) {
    ({ reply, actions, artifacts } = await routeBot(
      bot,
      effectiveMessage,
      Boolean(opts.tickAuthorized),
    ));
  } else {
    try {
      state = loadState();
      reply = await llmReply(
        bot,
        [
          ...(opts.history || []).slice(-8),
          {
            role: "user",
            content: `[thread: ${bot.handle}/${topic.label}] ${effectiveMessage}`,
          },
        ],
        state,
      );
      actions = [`llm:${llmProvider()}`];
    } catch (err) {
      const fallback = await routeBot(
        bot,
        effectiveMessage,
        Boolean(opts.tickAuthorized),
      );
      const why = err instanceof Error ? err.message : "model unavailable";
      reply = `${fallback.reply}\n\n_(Ollama fallback: ${why})_`;
      actions = [...fallback.actions, "fallback"];
      artifacts = fallback.artifacts;
    }
  }

  state = loadState();
  const thread = appendThread(state, bot.id, topic.id, [
    {
      role: "assistant",
      name: bot.name,
      body: reply,
      at: new Date().toISOString(),
      artifacts,
    },
  ]);

  return {
    reply,
    actions,
    artifacts,
    state: loadState(),
    botId: bot.id,
    topicId: topic.id,
    thread,
  };
}
