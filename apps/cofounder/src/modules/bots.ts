import {
  MOCK,
  isLive,
  type GatewayProvider,
} from "../lib/connectors.js";

export type BotId =
  | "cofounder"
  | "stripe"
  | "posthog"
  | "linear"
  | "github"
  | "slack"
  | "cursor"
  | "linkedin"
  | "email"
  | "calendar"
  | "notes"
  | "investors"
  | "tiktok"
  | "twitter";

/** Functional desk groups — not a flat “connectors” list. */
export type BotGroup =
  | "core"
  | "shipping"
  | "outreach"
  | "support"
  | "marketing"
  | "finance";

export const BOT_GROUP_META: Record<
  BotGroup,
  { label: string; hint: string }
> = {
  core: { label: "Core", hint: "Orchestrator · daily loop" },
  shipping: { label: "Shipping", hint: "Ship product · issues · PRs" },
  outreach: { label: "Outreach", hint: "CRM · contacts · outbound" },
  support: { label: "Support", hint: "Comms · calendar · notes" },
  marketing: { label: "Marketing", hint: "Social signal · content angles" },
  finance: { label: "Finance", hint: "Revenue · Stripe test mode" },
};

export type TopicDef = {
  id: string;
  label: string;
  hint?: string;
};

export type BotDef = {
  id: BotId;
  name: string;
  handle: string;
  role: string;
  group: BotGroup;
  connector?:
    | "stripe"
    | "posthog"
    | "linear"
    | "github"
    | "slack"
    | "ollama"
    | "openrouter"
    | "openai"
    | "linkedin"
    | "resend"
    | "calendar"
    | "granola"
    | "apify";
  color: string;
  initials: string;
  /** Real brand mark under /logos (Simple Icons / Wikimedia / official favicon). */
  logo: string;
  subtitle: string;
  welcome: string;
  hints: string[];
  /** Nested thread-specific chats under this connector. */
  topics: TopicDef[];
  /** Soft-launch bots (Apify-backed later). */
  comingSoon?: boolean;
};

function topics(...items: Array<[string, string, string?]>): TopicDef[] {
  return items.map(([id, label, hint]) => ({ id, label, hint }));
}

export const BOTS: BotDef[] = [
  {
    id: "cofounder",
    name: "Cofounder",
    handle: "@cofounder",
    role: "Orchestrator",
    group: "core",
    color: "#111827",
    initials: "CF",
    logo: "/logos/cofounder.svg",
    subtitle: "CRM orchestrator · daily loop",
    welcome:
      "I’m your cofounder CRM agent on a Fly Sprite. Today is the glance board — Shipping, Outreach, Support, and Marketing bots live in the alley. They suggest; you approve.",
    hints: ["status", "run tick", "show board", "meeting notes"],
    topics: topics(
      ["general", "general", "status"],
      ["daily-briefing", "daily-briefing", "run tick"],
      ["approvals", "approvals", "show drafts"],
    ),
  },
  {
    id: "linear",
    name: "Linear",
    handle: "@linear",
    role: "Issues",
    group: "shipping",
    connector: "linear",
    color: "#5E6AD2",
    initials: "LN",
    logo: "/logos/linear.png",
    subtitle: "Issues filed from product signals",
    welcome:
      "Linear bot. I list issues filed from PostHog and link fix PRs.",
    hints: ["list issues", "what broke?", "latest issue"],
    topics: topics(
      ["general", "general", "list issues"],
      ["open-issues", "open-issues", "list issues"],
      ["triage", "triage", "what broke?"],
    ),
  },
  {
    id: "github",
    name: "GitHub",
    handle: "@github",
    role: "Code",
    group: "shipping",
    connector: "github",
    color: "#24292F",
    initials: "GH",
    logo: "/logos/github.png",
    subtitle: "Fix PRs · never merges",
    welcome:
      "GitHub bot. I open fix PRs and refuse to merge. Ask about open PRs or try a merge to see the guardrail.",
    hints: ["list PRs", "try merge", "checks"],
    topics: topics(
      ["general", "general", "list PRs"],
      ["open-prs", "open-prs", "list PRs"],
      ["checks", "checks", "checks"],
      ["merge-guard", "merge-guard", "try merge"],
    ),
  },
  {
    id: "cursor",
    name: "Cursor",
    handle: "@cursor",
    role: "Coding",
    group: "shipping",
    connector: "ollama",
    color: "#000000",
    initials: "CU",
    logo: "/logos/cursor.png",
    subtitle: "Coding handoff · Ollama Cloud planner",
    welcome:
      "Cursor bot. Briefs use the Ollama Sprites connector as our AI provider. Pair Nomo on a Mac to watch Cursor from your phone.",
    hints: ["what should I fix?", "open PR brief", "coding status"],
    topics: topics(
      ["general", "general", "what should I fix?"],
      ["fix-briefs", "fix-briefs", "what should I fix?"],
      ["pr-briefs", "pr-briefs", "open PR brief"],
    ),
  },
  {
    id: "posthog",
    name: "PostHog",
    handle: "@posthog",
    role: "Product",
    group: "shipping",
    connector: "posthog",
    color: "#1D4AFF",
    initials: "PH",
    logo: "/logos/posthog.png",
    subtitle: "Downloads · WAU · exceptions",
    welcome:
      "PostHog bot. I watch downloads, active users, rage clicks, and planted crashes on Ripple.",
    hints: ["downloads", "WAU", "exceptions", "funnel"],
    topics: topics(
      ["general", "general", "WAU"],
      ["exceptions", "exceptions", "exceptions"],
      ["funnel", "funnel", "funnel"],
      ["downloads", "downloads", "downloads"],
    ),
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    handle: "@linkedin",
    role: "Outreach CRM",
    group: "outreach",
    connector: "linkedin",
    color: "#0A66C2",
    initials: "LI",
    logo: "/logos/linkedin.svg",
    subtitle: "Leads · contacts · posts · never auto-publishes",
    welcome:
      "LinkedIn is your outreach CRM. Draft founder posts and work leads/contacts here. Approval logs intent only — you publish yourself. Apify profile enrich is next.",
    hints: ["draft post", "show leads", "approve post", "reject post"],
    topics: topics(
      ["general", "general", "draft post"],
      ["leads", "leads", "show leads"],
      ["drafts", "drafts", "show post"],
      ["scheduled", "scheduled", "draft post"],
    ),
  },
  {
    id: "email",
    name: "Resend",
    handle: "@email",
    role: "Outbound",
    group: "outreach",
    connector: "resend",
    color: "#000000",
    initials: "RE",
    logo: "/logos/email.png",
    subtitle: "Resend connector · approve then send",
    welcome:
      "Resend bot. Draft investor updates and newsletters here. Approve first, then say “send to you@domain.com” — I never auto-send from a tick.",
    hints: [
      "inbox",
      "draft investor email",
      "draft newsletter",
      "approve investor",
      "send to delivered@resend.dev",
    ],
    topics: topics(
      ["inbox", "inbox", "inbox"],
      ["investor-mail", "investor-mail", "draft investor email"],
      ["newsletter", "newsletter", "draft newsletter"],
      ["send", "send", "send to delivered@resend.dev"],
    ),
  },
  {
    id: "investors",
    name: "Investors",
    handle: "#investors",
    role: "Fundraising",
    group: "outreach",
    color: "#C2410C",
    initials: "IV",
    logo: "/logos/investors.svg",
    subtitle: "Investor updates · never auto-sends",
    welcome:
      "Investor room. Draft or approve investor updates. Pair with @email / Resend to send after you approve.",
    hints: ["show update", "draft update", "approve investor", "reject investor"],
    topics: topics(
      ["updates", "updates", "show update"],
      ["asks", "asks", "draft update"],
      ["approvals", "approvals", "approve investor"],
    ),
  },
  {
    id: "slack",
    name: "Slack",
    handle: "@slack",
    role: "Comms",
    group: "support",
    connector: "slack",
    color: "#E01E5A",
    initials: "SL",
    logo: "/logos/slack.svg",
    subtitle: "Daily briefing delivery",
    welcome:
      "Slack bot. I deliver the daily briefing. Newsletter / investor email never goes out from here.",
    hints: ["last briefing", "post briefing", "status"],
    topics: topics(
      ["general", "general", "last briefing"],
      ["briefing-delivery", "briefing-delivery", "post briefing"],
    ),
  },
  {
    id: "calendar",
    name: "Calendar",
    handle: "@calendar",
    role: "Schedule",
    group: "support",
    connector: "calendar",
    color: "#EF4444",
    initials: "CA",
    logo: "/logos/calendar.svg",
    subtitle: "Agenda · schedule · conflicts",
    welcome:
      "Calendar agent. I manage your founder agenda on this Sprite (and Google Calendar via Custom API when connected). Ask for today / this week, or say “schedule investor sync tomorrow 10am”.",
    hints: [
      "today",
      "this week",
      "schedule investor sync tomorrow 10am",
      "conflicts",
      "cancel investor sync",
    ],
    topics: topics(
      ["today", "today", "today"],
      ["week", "week", "this week"],
      ["meetings", "meetings", "this week"],
      ["scheduling", "scheduling", "schedule investor sync tomorrow 10am"],
    ),
  },
  {
    id: "notes",
    name: "Notes",
    handle: "@notes",
    role: "Meeting notes",
    group: "support",
    connector: "granola",
    color: "#0D9488",
    initials: "GN",
    logo: "/logos/cofounder.svg",
    subtitle: "Granola summaries · follow-ups",
    welcome:
      "Meeting notes from Granola (or demo seed). Ask for the latest summary, link a calendar event, or pull action items.",
    hints: [
      "latest notes",
      "summarize last meeting",
      "Acme notes",
      "action items",
    ],
    topics: topics(
      ["general", "general", "latest notes"],
      ["recent", "recent", "latest notes"],
      ["actions", "actions", "action items"],
    ),
  },
  {
    id: "tiktok",
    name: "TikTok",
    handle: "@tiktok",
    role: "Trends",
    group: "marketing",
    connector: "apify",
    color: "#111111",
    initials: "TT",
    logo: "/logos/tiktok.svg",
    subtitle: "Trend intel · Apify (coming)",
    welcome:
      "TikTok marketing bot. I’ll pull hashtag / creator signal via Apify (clockworks/tiktok-scraper) and turn it into content angles — drafts only, never auto-posts.",
    hints: ["trend watch", "content angles", "status"],
    topics: topics(
      ["general", "general", "status"],
      ["trends", "trends", "trend watch"],
      ["angles", "angles", "content angles"],
    ),
    comingSoon: true,
  },
  {
    id: "twitter",
    name: "X",
    handle: "@x",
    role: "Social listen",
    group: "marketing",
    connector: "apify",
    color: "#0F1419",
    initials: "X",
    logo: "/logos/x.svg",
    subtitle: "Social listen · Apify (coming)",
    welcome:
      "X / Twitter marketing bot. I’ll listen for keywords and competitor chatter via Apify (apidojo/tweet-scraper) and draft hooks — you approve before anything goes out.",
    hints: ["listen", "hooks", "status"],
    topics: topics(
      ["general", "general", "status"],
      ["listen", "listen", "listen"],
      ["hooks", "hooks", "hooks"],
    ),
    comingSoon: true,
  },
  {
    id: "stripe",
    name: "Stripe",
    handle: "@stripe",
    role: "Finance",
    group: "finance",
    connector: "stripe",
    color: "#635BFF",
    initials: "ST",
    logo: "/logos/stripe.png",
    subtitle: "MRR · ARR · churn · subscribers",
    welcome:
      "Stripe bot. Ask for MRR, ARR run rate, logo churn, or subscriber counts. Test-mode only for the hackathon.",
    hints: ["MRR", "churn", "subscribers", "ARR"],
    topics: topics(
      ["general", "general", "MRR"],
      ["mrr", "mrr", "MRR"],
      ["churn", "churn", "churn"],
      ["subscribers", "subscribers", "subscribers"],
    ),
  },
];

export const BOT_GROUP_ORDER: BotGroup[] = [
  "core",
  "shipping",
  "outreach",
  "support",
  "marketing",
  "finance",
];

export function getTopic(bot: BotDef, topicId?: string): TopicDef {
  return (
    bot.topics.find((t) => t.id === topicId) ||
    bot.topics[0] || { id: "general", label: "general" }
  );
}

export function getBot(id: string | undefined): BotDef {
  return BOTS.find((b) => b.id === id) || BOTS[0];
}

export function connectorStatus(bot: BotDef): "mock" | "live" | "n/a" | "missing" {
  if (!bot.connector) return "n/a";
  if (bot.connector === "linkedin") return "n/a"; // draft-only, no Sprites connector
  if (bot.connector === "apify") return bot.comingSoon ? "n/a" : "missing";
  if (bot.connector === "granola") {
    if (MOCK) return "mock";
    return process.env.GRANOLA_API_KEY?.trim() ? "live" : "mock";
  }
  if (bot.connector === "calendar") {
    // Sprite-local calendar always works; "live" when Google Custom API is wired.
    if (MOCK) return "mock";
    return process.env.CALENDAR_CONNECTION_ID ||
      process.env.GOOGLE_CALENDAR_CONNECTION_ID
      ? "live"
      : "mock";
  }
  if (MOCK) return "mock";
  const provider =
    bot.connector === "slack"
      ? ("slack_bot" as const)
      : bot.connector === "ollama" || bot.connector === "openrouter"
        ? ("ollama" as const)
        : (bot.connector as GatewayProvider);
  return isLive(provider) ? "live" : "missing";
}

export function listBotsPublic() {
  return BOTS.map((b) => ({
    ...b,
    status: connectorStatus(b),
  }));
}
