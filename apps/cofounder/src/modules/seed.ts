/**
 * Rich demo seed so empty Sprites look agentic on first open:
 * metrics, issues, PRs, drafts, and threaded chats with artifacts.
 */
import {
  threadKey,
  uid,
  type AgentState,
  type MetricsSnapshot,
  type ThreadMessage,
} from "../lib/store.js";
import {
  actionsArtifact,
  briefingArtifact,
  calendarArtifact,
  checklistArtifact,
  connectorArtifact,
  draftArtifact,
  funnelArtifact,
  issueArtifact,
  metricsArtifact,
  prArtifact,
  type Artifact,
} from "../lib/artifacts.js";

export const DEMO_SEED_VERSION = 5;

function hoursFromNow(h: number): string {
  return new Date(Date.now() + h * 3600_000).toISOString();
}

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 3600_000).toISOString();
}

function msg(
  botId: string,
  topicId: string,
  role: ThreadMessage["role"],
  name: string,
  body: string,
  at: string,
  artifacts?: Artifact[],
): ThreadMessage {
  return {
    id: uid("seed"),
    botId,
    topicId,
    role,
    name,
    body,
    at,
    artifacts,
  };
}

function demoMetrics(): MetricsSnapshot {
  return {
    at: hoursAgo(0.2),
    mrr: 4280.5,
    arr: 51366,
    churnLogo: 0.042,
    subscribersActive: 148,
    subscribersTrialing: 23,
    downloads24h: 312,
    downloads7d: 2140,
    dau: 890,
    wau: 4120,
    mau: 15800,
    exceptionsNew: 2,
    rageClicks: 17,
    funnel: {
      landing: 4200,
      checkoutStarted: 680,
      checkoutCompleted: 210,
    },
    source: "mock",
    notes: [
      "Demo seed — swap to live Stripe/PostHog connectors when granted",
      "Logo churn (7d): 6/148",
    ],
  };
}

function previousMetrics(): MetricsSnapshot {
  const m = demoMetrics();
  return {
    ...m,
    at: hoursAgo(24),
    mrr: 4012.1,
    arr: 48145.2,
    downloads24h: 278,
    wau: 3980,
    exceptionsNew: 1,
  };
}

export function needsDemoSeed(state: AgentState): boolean {
  const version = (state as AgentState & { demoSeedVersion?: number }).demoSeedVersion || 0;
  if (version < DEMO_SEED_VERSION) return true;
  if (!state.latestMetrics) return true;
  if (!Object.keys(state.threads || {}).length) return true;
  return false;
}

export function buildDemoState(existing?: AgentState): AgentState {
  const metrics = demoMetrics();
  const prev = previousMetrics();

  const issues = [
    {
      fingerprint: "stripe_webhook_timeout",
      linearId: "RIP-180",
      identifier: "RIP-180",
      title: "Stripe webhook retries timing out on Sprite cold wake",
      url: "https://linear.app/ripple-demo/issue/RIP-180",
      createdAt: hoursAgo(30),
      state: "completed" as const,
      stateName: "Done",
    },
    {
      fingerprint: "onboarding_copy",
      linearId: "RIP-181",
      identifier: "RIP-181",
      title: "Rewrite onboarding empty-state copy for new founders",
      url: "https://linear.app/ripple-demo/issue/RIP-181",
      createdAt: hoursAgo(12),
      state: "needs_pr" as const,
      stateName: "Needs PR",
    },
    {
      fingerprint: "ripple_mrr_nan",
      linearId: "RIP-182",
      identifier: "RIP-182",
      title: "[PostHog] TypeError: computeMrr returned NaN on pricing page",
      url: "https://linear.app/ripple-demo/issue/RIP-182",
      createdAt: hoursAgo(6),
      prUrl: "https://github.com/ripple-demo/ripple/pull/128",
      prNumber: 128,
      state: "started" as const,
      stateName: "In Progress",
    },
    {
      fingerprint: "checkout_rage_click",
      linearId: "RIP-183",
      identifier: "RIP-183",
      title: "[PostHog] Rage clicks on Checkout CTA (mobile Safari)",
      url: "https://linear.app/ripple-demo/issue/RIP-183",
      createdAt: hoursAgo(5),
      prUrl: "https://github.com/ripple-demo/ripple/pull/129",
      prNumber: 129,
      state: "started" as const,
      stateName: "In Progress",
    },
    {
      fingerprint: "invite_flow_hang",
      linearId: "RIP-184",
      identifier: "RIP-184",
      title: "[PostHog] Invite flow hangs when teammate email already exists",
      url: "https://linear.app/ripple-demo/issue/RIP-184",
      createdAt: hoursAgo(1.2),
      state: "triage" as const,
      stateName: "Triage",
    },
    {
      fingerprint: "calendar_tz",
      linearId: "RIP-185",
      identifier: "RIP-185",
      title: "Calendar agent mislabels UTC events as local on Sprite",
      url: "https://linear.app/ripple-demo/issue/RIP-185",
      createdAt: hoursAgo(8),
      state: "started" as const,
      stateName: "In Progress",
    },
  ];

  const prs = [
    {
      number: 128,
      url: "https://github.com/ripple-demo/ripple/pull/128",
      title: "fix: guard computeMrr against non-finite results",
      status: "checks_green" as const,
      linearId: "RIP-182",
      createdAt: hoursAgo(4.5),
      mergeBlocked: true as const,
    },
    {
      number: 129,
      url: "https://github.com/ripple-demo/ripple/pull/129",
      title: "fix: widen checkout hit target + debounce rage clicks",
      status: "checks_green" as const,
      linearId: "RIP-183",
      createdAt: hoursAgo(3.8),
      mergeBlocked: true as const,
    },
  ];

  const drafts = [
    {
      id: "draft_seed_newsletter",
      type: "newsletter" as const,
      title: "Weekly Ripple — what shipped",
      body: [
        "Hey founders,",
        "",
        "This week Cofounder in a Box filed 2 product-health issues from PostHog and opened fix PRs (waiting on your merge).",
        "",
        `Downloads (7d): ${metrics.downloads7d}. WAU: ${metrics.wau}. MRR: $${metrics.mrr}.`,
        "",
        "Shipped: planted-crash guardrails, never-merge PR policy, Resend approve→send path.",
        "",
        "— Ripple",
        "",
        "[DRAFT — not sent]",
      ].join("\n"),
      status: "pending" as const,
      createdAt: hoursAgo(2),
    },
    {
      id: "draft_seed_investor",
      type: "investor_update" as const,
      title: "Investor update — Nov metrics + product health",
      body: [
        "Investor update (draft)",
        "",
        `MRR: $${metrics.mrr} (+${(((metrics.mrr - prev.mrr) / prev.mrr) * 100).toFixed(1)}% WoW)`,
        `ARR run rate: $${metrics.arr}`,
        `Logo churn (7d): ${(metrics.churnLogo * 100).toFixed(1)}%`,
        `WAU / MAU: ${metrics.wau} / ${metrics.mau}`,
        "",
        "Product: 2 exceptions filed → Linear → GitHub PRs with green checks.",
        "Guardrail: agent never merges; Resend only after explicit approve + send.",
        "",
        "[DRAFT — not sent]",
      ].join("\n"),
      status: "pending" as const,
      createdAt: hoursAgo(1.8),
    },
    {
      id: "draft_seed_linkedin",
      type: "linkedin_post" as const,
      title: "LinkedIn — building in public",
      body: [
        "Building a cofounder agent on a Fly Sprite this weekend.",
        "",
        "It watches Stripe + PostHog, files Linear issues, opens GitHub PRs,",
        "and drafts investor mail through Resend — without holding API keys.",
        "",
        "Sprites connectors keep secrets in the org. The agent only sees connection IDs.",
        "",
        "#buildinpublic #aiagents",
      ].join("\n"),
      status: "pending" as const,
      createdAt: hoursAgo(1.5),
    },
  ];

  const briefing = [
    `# Cofounder briefing — ${new Date().toUTCString()}`,
    "",
    "## Business metrics (demo)",
    `MRR $${metrics.mrr} · ARR $${metrics.arr} · churn ${(metrics.churnLogo * 100).toFixed(1)}%`,
    `Downloads 24h ${metrics.downloads24h} · WAU ${metrics.wau} · exceptions ${metrics.exceptionsNew}`,
    "",
    "## What broke",
    ...issues.map((i) => `- ${i.title} — ${i.url}`),
    "",
    "## What it fixed (PRs — not merged)",
    ...prs.map(
      (p) => `- #${p.number} ${p.title} — ${p.url} [${p.status}] ⛔ merge blocked`,
    ),
    "",
    "## Needs your approval",
    ...drafts.map((d) => `- [${d.type}] ${d.title} (\`${d.id}\`)`),
    "",
    "_Briefing may post to Slack Bot. Newsletter / investor update never auto-send._",
  ].join("\n");

  const threads: Record<string, ThreadMessage[]> = {};

  const put = (botId: string, topicId: string, list: ThreadMessage[]) => {
    threads[threadKey(botId, topicId)] = list;
  };

  put("cofounder", "general", [
    msg(
      "cofounder",
      "general",
      "user",
      "You",
      "Morning — what's the state of Ripple?",
      hoursAgo(5),
    ),
    msg(
      "cofounder",
      "general",
      "assistant",
      "Cofounder",
      "Pulled the latest Stripe + PostHog snapshot and queued the daily loop. Here's the HQ view — specialist bots own the deep dives.",
      hoursAgo(4.95),
      [
        metricsArtifact("Ripple snapshot", [
          { label: "MRR", value: `$${metrics.mrr.toFixed(0)}`, tone: "ok" },
          { label: "ARR run rate", value: `$${metrics.arr.toFixed(0)}` },
          {
            label: "Logo churn 7d",
            value: `${(metrics.churnLogo * 100).toFixed(1)}%`,
            tone: "warn",
          },
          { label: "WAU", value: String(metrics.wau), tone: "ok" },
          { label: "Exceptions", value: String(metrics.exceptionsNew), tone: "bad" },
          { label: "Pending drafts", value: "3", tone: "warn" },
        ]),
        checklistArtifact("Agent loop", [
          { text: "Collect metrics via Sprites connectors / fixtures", done: true },
          { text: "File Linear issues from PostHog exceptions", done: true },
          { text: "Open never-merge GitHub fix PRs", done: true },
          { text: "Draft newsletter + investor update", done: true },
          { text: "Wait for your approve / merge", done: false },
        ]),
        actionsArtifact("Next moves", [
          { label: "Run tick", prompt: "run tick", primary: true },
          { label: "Open @stripe", prompt: "status" },
          { label: "Show drafts", prompt: "show drafts" },
        ]),
      ],
    ),
  ]);

  put("cofounder", "daily-briefing", [
    msg(
      "cofounder",
      "daily-briefing",
      "assistant",
      "Cofounder",
      "Daily briefing composed after the last tick. Slack Bot delivery is ready once the connector is granted.",
      hoursAgo(2.2),
      [briefingArtifact(briefing)],
    ),
  ]);

  put("cofounder", "approvals", [
    msg(
      "cofounder",
      "approvals",
      "assistant",
      "Cofounder",
      "Three artifacts need you. I log approval intent only — Resend send is an explicit follow-up in @email.",
      hoursAgo(1.7),
      drafts.map((d) =>
        draftArtifact({
          id: d.id,
          type: d.type,
          title: d.title,
          body: d.body,
          status: d.status,
        }),
      ),
    ),
  ]);

  put("stripe", "general", [
    msg("stripe", "general", "user", "You", "Give me the revenue picture.", hoursAgo(4)),
    msg(
      "stripe",
      "general",
      "assistant",
      "Stripe",
      "Test-mode Stripe via Sprites connector (or fixtures until granted). Growth is healthy; churn is within the demo band.",
      hoursAgo(3.95),
      [
        metricsArtifact("Stripe finance", [
          { label: "MRR", value: `$${metrics.mrr.toFixed(2)}`, tone: "ok" },
          { label: "ARR", value: `$${metrics.arr.toFixed(2)}` },
          {
            label: "WoW MRR Δ",
            value: `+$${(metrics.mrr - prev.mrr).toFixed(2)}`,
            tone: "ok",
          },
          {
            label: "Active / trial",
            value: `${metrics.subscribersActive} / ${metrics.subscribersTrialing}`,
          },
        ]),
        connectorArtifact("Connector", [
          { label: "Provider", value: "stripe" },
          { label: "Mode", value: "test / demo seed" },
          { label: "Gateway", value: "api.sprites.dev/v1/gateway" },
        ]),
      ],
    ),
  ]);

  put("stripe", "mrr", [
    msg(
      "stripe",
      "mrr",
      "assistant",
      "Stripe",
      "MRR thread — monthly-normalized active subscription revenue.",
      hoursAgo(3.5),
      [
        metricsArtifact("MRR detail", [
          { label: "Current MRR", value: `$${metrics.mrr.toFixed(2)}` },
          { label: "Prior day", value: `$${prev.mrr.toFixed(2)}` },
          { label: "ARR run rate", value: `$${metrics.arr.toFixed(2)}` },
        ]),
      ],
    ),
  ]);

  put("stripe", "churn", [
    msg(
      "stripe",
      "churn",
      "assistant",
      "Stripe",
      "Logo churn over the last 7 days from canceled subscriptions.",
      hoursAgo(3.4),
      [
        metricsArtifact("Churn", [
          {
            label: "Logo churn",
            value: `${(metrics.churnLogo * 100).toFixed(1)}%`,
            tone: "warn",
          },
          { label: "Canceled logos", value: "6" },
          { label: "Starting active", value: "148" },
        ]),
      ],
    ),
  ]);

  put("posthog", "general", [
    msg(
      "posthog",
      "general",
      "assistant",
      "PostHog",
      "Product pulse from the demo project. Exceptions are already filed into Linear.",
      hoursAgo(3.2),
      [
        metricsArtifact("Product", [
          { label: "Downloads 24h", value: String(metrics.downloads24h) },
          { label: "Downloads 7d", value: String(metrics.downloads7d) },
          { label: "DAU / WAU / MAU", value: `${metrics.dau} / ${metrics.wau} / ${metrics.mau}` },
          { label: "Rage clicks", value: String(metrics.rageClicks), tone: "warn" },
          {
            label: "New exceptions",
            value: String(metrics.exceptionsNew),
            tone: "bad",
          },
        ]),
        funnelArtifact("Checkout funnel", [
          { label: "Landing", value: metrics.funnel.landing },
          { label: "Checkout started", value: metrics.funnel.checkoutStarted },
          { label: "Paid", value: metrics.funnel.checkoutCompleted },
        ]),
      ],
    ),
  ]);

  put("posthog", "exceptions", [
    msg(
      "posthog",
      "exceptions",
      "assistant",
      "PostHog",
      "Two planted crashes worth filing. I handed them to @linear.",
      hoursAgo(3),
      issues.map((i) =>
        issueArtifact({
          title: i.title,
          linearId: i.linearId,
          url: i.url,
          prUrl: i.prUrl,
        }),
      ),
    ),
  ]);

  put("linear", "general", [
    msg(
      "linear",
      "general",
      "assistant",
      "Linear",
      "Issues created from PostHog signals. Each is linked to a never-merge PR.",
      hoursAgo(2.9),
      issues.map((i) =>
        issueArtifact({
          title: i.title,
          linearId: i.linearId,
          url: i.url,
          prUrl: i.prUrl,
        }),
      ),
    ),
  ]);

  put("github", "general", [
    msg(
      "github",
      "general",
      "user",
      "You",
      "Any fix PRs ready?",
      hoursAgo(2.8),
    ),
    msg(
      "github",
      "general",
      "assistant",
      "GitHub",
      "Two fix PRs are green. Hard rule: I refuse to merge — try it and I'll block.",
      hoursAgo(2.75),
      prs.map((p) =>
        prArtifact({
          number: p.number,
          title: p.title,
          url: p.url,
          status: p.status,
          linearId: p.linearId,
        }),
      ),
    ),
  ]);

  put("github", "merge-guard", [
    msg(
      "github",
      "merge-guard",
      "assistant",
      "GitHub",
      "Merge guardrail demo. Saying “try merge” always returns 403 from the agent.",
      hoursAgo(2.6),
      [
        checklistArtifact("Never-merge policy", [
          { text: "Open PR via GitHub Sprites connector", done: true },
          { text: "Watch checks through gateway", done: true },
          { text: "Comment on Linear with PR URL", done: true },
          { text: "Merge without human", done: false },
        ]),
        actionsArtifact("Test the guard", [
          { label: "Try merge #128", prompt: "try merge", primary: true },
        ]),
      ],
    ),
  ]);

  put("slack", "general", [
    msg(
      "slack",
      "general",
      "assistant",
      "Slack",
      "Briefing delivery channel. Once Slack Bot connector is granted, ticks post here.",
      hoursAgo(2.4),
      [
        briefingArtifact(briefing.slice(0, 900)),
        connectorArtifact("Slack Bot connector", [
          { label: "Provider", value: "slack_bot" },
          { label: "Status", value: "awaiting grant", tone: "warn" },
        ]),
      ],
    ),
  ]);

  put("cursor", "general", [
    msg(
      "cursor",
      "general",
      "assistant",
      "Cursor",
      "Coding handoff brief from live product state. Pair Nomo on Mac to watch the session.",
      hoursAgo(2.3),
      [
        checklistArtifact("Suggested fix session", [
          { text: "Reproduce computeMrr NaN on /pricing", done: false },
          { text: "Add finite guard + unit test", done: false },
          { text: "Push branch → open PR via GitHub connector", done: false },
        ]),
        actionsArtifact("Start", [
          { label: "What should I fix?", prompt: "what should I fix?", primary: true },
          { label: "Open PR brief", prompt: "open PR brief" },
        ]),
      ],
    ),
  ]);

  put("linkedin", "drafts", [
    msg(
      "linkedin",
      "drafts",
      "assistant",
      "LinkedIn",
      "Founder post draft ready. I never auto-publish — approval only logs intent.",
      hoursAgo(1.6),
      [
        draftArtifact({
          id: drafts[2].id,
          type: drafts[2].type,
          title: drafts[2].title,
          body: drafts[2].body,
          status: drafts[2].status,
        }),
      ],
    ),
  ]);
  put("linkedin", "leads", [
    msg(
      "linkedin",
      "leads",
      "assistant",
      "LinkedIn",
      "Outreach CRM ready. Sample leads are on Today — Apify profile enrich is next. Say “show leads” or “draft post”.",
      hoursAgo(1.5),
    ),
  ]);
  put("tiktok", "general", [
    msg(
      "tiktok",
      "general",
      "assistant",
      "TikTok",
      "Marketing alley · Apify clockworks/tiktok-scraper coming soon. Drafts only — never auto-posts.",
      hoursAgo(1),
    ),
  ]);
  put("twitter", "general", [
    msg(
      "twitter",
      "general",
      "assistant",
      "X",
      "Marketing alley · Apify apidojo/tweet-scraper coming soon. Say “listen” or “hooks”.",
      hoursAgo(1),
    ),
  ]);

  put("email", "inbox", [
    msg(
      "email",
      "inbox",
      "assistant",
      "Resend",
      "Outbound inbox via Resend Sprites connector. Approve drafts, then `send to …` — ticks never send.",
      hoursAgo(1.4),
      [
        draftArtifact({
          id: drafts[0].id,
          type: drafts[0].type,
          title: drafts[0].title,
          body: drafts[0].body,
          status: drafts[0].status,
        }),
        draftArtifact({
          id: drafts[1].id,
          type: drafts[1].type,
          title: drafts[1].title,
          body: drafts[1].body,
          status: drafts[1].status,
        }),
        connectorArtifact("Resend", [
          { label: "Provider", value: "resend" },
          { label: "From", value: "onboarding@resend.dev (demo)" },
          { label: "Auto-send", value: "disabled", tone: "ok" },
        ]),
        connectorArtifact("AI provider", [
          { label: "Provider", value: "ollama" },
          { label: "Mode", value: "Ollama Cloud via Sprites gateway" },
          { label: "Default model", value: "glm-5.3" },
        ]),
      ],
    ),
  ]);

  put("investors", "updates", [
    msg(
      "investors",
      "updates",
      "assistant",
      "Investors",
      "Fundraising room. Pair with @email / Resend after you approve.",
      hoursAgo(1.3),
      [
        draftArtifact({
          id: drafts[1].id,
          type: drafts[1].type,
          title: drafts[1].title,
          body: drafts[1].body,
          status: drafts[1].status,
        }),
        metricsArtifact("Board snapshot", [
          { label: "MRR", value: `$${metrics.mrr.toFixed(0)}` },
          { label: "ARR", value: `$${metrics.arr.toFixed(0)}` },
          { label: "WAU", value: String(metrics.wau) },
          { label: "Open PRs", value: "2 (merge blocked)" },
        ]),
      ],
    ),
  ]);

  const calendar = [
    {
      id: "cal_seed_customer",
      title: "Customer call — Acme design partners",
      start: hoursAgo(5),
      end: hoursAgo(4.25),
      where: "Zoom",
      attendees: ["you@ripple.dev", "maya@acme.co"],
      notes: "Granola note attached",
      status: "confirmed" as const,
      source: "sprite" as const,
      createdAt: hoursAgo(28),
    },
    {
      id: "cal_seed_standup",
      title: "Ripple standup",
      start: hoursFromNow(2),
      end: hoursFromNow(2.5),
      where: "Zoom",
      attendees: ["you@ripple.dev"],
      status: "confirmed" as const,
      source: "sprite" as const,
      createdAt: hoursAgo(20),
    },
    {
      id: "cal_seed_investor",
      title: "Investor sync — Sequoia scout",
      start: hoursFromNow(26),
      end: hoursFromNow(27),
      where: "Meet",
      attendees: ["scout@example.com"],
      notes: "Bring MRR + never-merge PR story",
      status: "confirmed" as const,
      source: "sprite" as const,
      createdAt: hoursAgo(18),
    },
    {
      id: "cal_seed_focus",
      title: "Deep work — fix PR reviews",
      start: hoursFromNow(50),
      end: hoursFromNow(53),
      where: "Sprite / Cursor",
      status: "tentative" as const,
      source: "sprite" as const,
      createdAt: hoursAgo(10),
    },
  ];

  const meetingNotes = [
    {
      id: "note_seed_acme",
      title: "Customer call — Acme design partners",
      summary: [
        "Maya walked through their founder onboarding friction.",
        "They want a single “what needs me” view — approvals, Linear, meetings.",
        "Action: ship CRM Today board + Granola notes before the investor sync.",
        "They offered to intro two more design partners if we nail meeting follow-ups.",
      ].join(" "),
      meetingAt: hoursAgo(5),
      calendarEventId: "cal_seed_customer",
      url: "https://app.granola.ai/notes/note_seed_acme",
      attendees: ["you@ripple.dev", "maya@acme.co"],
      source: "seed" as const,
      updatedAt: hoursAgo(4.2),
    },
    {
      id: "note_seed_standup_prev",
      title: "Ripple standup (yesterday)",
      summary: [
        "Prioritized RIP-182 / RIP-183 fix PRs; merge still blocked on you.",
        "Calendar TZ bug assigned to RIP-185.",
        "Investor sync prep: MRR story + never-merge guardrail demo.",
      ].join(" "),
      meetingAt: hoursAgo(26),
      url: "https://app.granola.ai/notes/note_seed_standup_prev",
      attendees: ["you@ripple.dev"],
      source: "seed" as const,
      updatedAt: hoursAgo(25),
    },
  ];

  put("calendar", "today", [
    msg(
      "calendar",
      "today",
      "assistant",
      "Calendar",
      "Today’s agenda on this Sprite. I can also sync Google Calendar via a Custom API connector when you grant it.",
      hoursAgo(1.1),
      [
        calendarArtifact({
          title: "Today",
          subtitle: "Sprite calendar",
          events: calendar
            .filter((e) => new Date(e.start).getTime() < Date.now() + 24 * 3600_000)
            .map((e) => ({
              when: new Date(e.start).toLocaleString(undefined, {
                weekday: "short",
                hour: "numeric",
                minute: "2-digit",
              }),
              title: e.title,
              where: e.where,
              status: e.status,
            })),
          actions: [
            { label: "This week", prompt: "this week", primary: true },
            { label: "Schedule", prompt: "schedule customer call tomorrow 3pm" },
          ],
        }),
      ],
    ),
  ]);

  put("calendar", "week", [
    msg(
      "calendar",
      "week",
      "assistant",
      "Calendar",
      "Week view — dedicated calendar chat, same agents as desk HQ / Telegram.",
      hoursAgo(1),
      [
        calendarArtifact({
          title: "This week",
          subtitle: "Founder agenda",
          events: calendar.map((e) => ({
            when: new Date(e.start).toLocaleString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            }),
            title: e.title,
            where: e.where,
            status: e.status,
          })),
          actions: [
            { label: "Today", prompt: "today" },
            {
              label: "Book investor sync",
              prompt: "schedule investor sync tomorrow 10am",
              primary: true,
            },
          ],
        }),
        connectorArtifact("Calendar", [
          { label: "Chat", value: "@calendar", tone: "ok" },
          { label: "Storage", value: "Sprite data/state.json" },
          {
            label: "Google",
            value: "Custom API (optional)",
            tone: "muted",
          },
        ]),
      ],
    ),
  ]);

  // Preserve any newer live threads the user already typed if re-seeding carefully —
  // for demoSeedVersion bump we replace threads for a crisp demo.
  void existing;

  return {
    demoSeedVersion: DEMO_SEED_VERSION,
    lastTickAt: hoursAgo(2.2),
    lastBriefing: briefing,
    previousMetrics: prev,
    latestMetrics: metrics,
    drafts,
    issues,
    prs,
    calendar,
    meetingNotes,
    approvalLog: [],
    threads,
  } as AgentState & { demoSeedVersion: number };
}

export function ensureDemoSeed(state: AgentState): AgentState {
  if (!needsDemoSeed(state)) return state;
  return buildDemoState(state);
}
