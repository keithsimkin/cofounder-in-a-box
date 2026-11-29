import fs from "node:fs";
import path from "node:path";
import type { Artifact } from "./artifacts.js";

export type ApprovalStatus = "pending" | "approved" | "rejected";
export type { Artifact };

export type Draft = {
  id: string;
  type: "newsletter" | "investor_update" | "outbound_email" | "linkedin_post";
  title: string;
  body: string;
  status: ApprovalStatus;
  createdAt: string;
  decidedAt?: string;
};

/** CRM board column derived from Linear state + linked PRs. */
export type BoardColumnId =
  | "triage"
  | "doing"
  | "needs_pr"
  | "in_review"
  | "done";

export type IssueWorkflowState =
  | "triage"
  | "backlog"
  | "unstarted"
  | "started"
  | "needs_pr"
  | "completed"
  | "canceled";

export type TrackedIssue = {
  fingerprint: string;
  linearId: string;
  title: string;
  url?: string;
  createdAt: string;
  prUrl?: string;
  prNumber?: number;
  /** Linear workflow state (or seed equivalent). */
  state?: IssueWorkflowState;
  stateName?: string;
  identifier?: string;
  /** When set (e.g. after board DnD), wins over derived column from state/PR. */
  boardColumn?: BoardColumnId;
};

export type MeetingNote = {
  id: string;
  title: string;
  summary: string;
  meetingAt?: string;
  calendarEventId?: string;
  url?: string;
  attendees?: string[];
  source: "granola" | "seed";
  updatedAt: string;
};

export type TrackedPr = {
  number: number;
  url: string;
  title: string;
  status: "open" | "checks_green" | "closed";
  linearId?: string;
  createdAt: string;
  mergeBlocked: true;
};

export type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
  where?: string;
  attendees?: string[];
  notes?: string;
  status: "confirmed" | "tentative" | "canceled";
  source: "sprite" | "google";
  createdAt: string;
};

export type MetricsSnapshot = {
  at: string;
  mrr: number;
  arr: number;
  churnLogo: number;
  subscribersActive: number;
  subscribersTrialing: number;
  downloads24h: number;
  downloads7d: number;
  dau: number;
  wau: number;
  mau: number;
  exceptionsNew: number;
  rageClicks: number;
  funnel: {
    landing: number;
    checkoutStarted: number;
    checkoutCompleted: number;
  };
  source: "mock" | "live";
  notes?: string[];
};

export type ThreadMessage = {
  id: string;
  botId: string;
  /** Nested topic under a connector bot, e.g. "mrr" under stripe. */
  topicId?: string;
  role: "user" | "assistant" | "system";
  name: string;
  body: string;
  at: string;
  /** Structured artifacts released by the agent (cards, funnels, PRs…). */
  artifacts?: Artifact[];
};

/** Persist key for a bot topic thread. */
export function threadKey(botId: string, topicId = "general"): string {
  return `${botId}::${topicId || "general"}`;
}

export type AgentState = {
  /** Bumps when demo seed content should refresh. */
  demoSeedVersion?: number;
  lastTickAt?: string;
  lastBriefing?: string;
  previousMetrics?: MetricsSnapshot;
  latestMetrics?: MetricsSnapshot;
  drafts: Draft[];
  issues: TrackedIssue[];
  prs: TrackedPr[];
  /** Founder calendar — Sprite-local, optional Google via Custom API. */
  calendar: CalendarEvent[];
  /** Granola (or seeded) meeting notes. */
  meetingNotes: MeetingNote[];
  approvalLog: Array<{
    at: string;
    draftId: string;
    action: ApprovalStatus;
  }>;
  /** Persisted chat history per bot channel. */
  threads: Record<string, ThreadMessage[]>;
  /** Telegram remote sessions keyed by chat id. */
  telegramSessions?: Record<
    string,
    { botId: string; topicId: string }
  >;
  /** Per-chat tick secrets for Telegram /tick. */
  telegramTickSecrets?: Record<string, string>;
};

const DEFAULT_STATE: AgentState = {
  drafts: [],
  issues: [],
  prs: [],
  calendar: [],
  meetingNotes: [],
  approvalLog: [],
  threads: {},
};

function dataDir() {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function statePath() {
  return path.join(dataDir(), "state.json");
}

export function loadState(): AgentState {
  const file = statePath();
  if (!fs.existsSync(file)) return structuredClone(DEFAULT_STATE);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as AgentState;
    return {
      ...structuredClone(DEFAULT_STATE),
      ...raw,
      drafts: raw.drafts ?? [],
      issues: raw.issues ?? [],
      prs: raw.prs ?? [],
      calendar: raw.calendar ?? [],
      meetingNotes: raw.meetingNotes ?? [],
      approvalLog: raw.approvalLog ?? [],
      threads: raw.threads ?? {},
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state: AgentState): void {
  fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
}

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
