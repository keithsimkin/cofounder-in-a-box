/**
 * Founder execution board — Linear issues + linked GitHub PRs → CRM columns.
 */
import type {
  AgentState,
  BoardColumnId,
  IssueWorkflowState,
  TrackedIssue,
  TrackedPr,
} from "../lib/store.js";

export type BoardCard = {
  id: string;
  column: BoardColumnId;
  title: string;
  linearId: string;
  identifier?: string;
  url?: string;
  stateName?: string;
  prNumber?: number;
  prUrl?: string;
  prStatus?: TrackedPr["status"];
  prTitle?: string;
  createdAt: string;
};

export type BoardColumn = {
  id: BoardColumnId;
  label: string;
  hint: string;
  cards: BoardCard[];
};

export const BOARD_COLUMNS: Array<{
  id: BoardColumnId;
  label: string;
  hint: string;
}> = [
  { id: "triage", label: "Triage", hint: "Just filed · needs a look" },
  { id: "doing", label: "Doing", hint: "In progress" },
  { id: "needs_pr", label: "Needs PR", hint: "Open issue · no fix yet" },
  { id: "in_review", label: "In review", hint: "PR open · you merge" },
  { id: "done", label: "Done", hint: "Shipped or closed" },
];

function linkedPr(
  issue: TrackedIssue,
  prs: TrackedPr[],
): TrackedPr | undefined {
  if (issue.prNumber != null) {
    const byNum = prs.find((p) => p.number === issue.prNumber);
    if (byNum) return byNum;
  }
  return prs.find(
    (p) =>
      p.linearId === issue.linearId ||
      (issue.identifier && p.linearId === issue.identifier),
  );
}

export function mapLinearStateName(
  name?: string,
  type?: string,
): IssueWorkflowState {
  const n = (name || "").toLowerCase();
  const t = (type || "").toLowerCase();
  if (t === "completed" || /done|complete|shipped/.test(n)) return "completed";
  if (t === "canceled" || /cancel|wont|won't/.test(n)) return "canceled";
  if (t === "started" || /progress|doing|active|in progress/.test(n))
    return "started";
  if (/needs?\s*pr|awaiting pr|no pr/.test(n)) return "needs_pr";
  if (/triage/.test(n)) return "triage";
  if (t === "backlog" || /backlog/.test(n)) return "backlog";
  if (t === "unstarted" || /todo|ready|unstarted/.test(n)) return "unstarted";
  return "unstarted";
}

export function columnForIssue(
  issue: TrackedIssue,
  prs: TrackedPr[],
): BoardColumnId {
  if (issue.boardColumn) return issue.boardColumn;
  const pr = linkedPr(issue, prs);
  const state = issue.state || "unstarted";

  if (state === "completed" || state === "canceled") return "done";
  if (pr?.status === "closed") return "done";
  if (pr) return "in_review";
  if (state === "started") return "doing";
  if (state === "needs_pr") return "needs_pr";
  if (state === "triage") return "triage";
  // Open issue, no PR — needs a fix
  if (!pr && (state === "backlog" || state === "unstarted")) return "needs_pr";
  return "triage";
}

export function buildBoard(state: AgentState): BoardColumn[] {
  const prs = state.prs || [];
  const cards: BoardCard[] = (state.issues || []).map((issue) => {
    const pr = linkedPr(issue, prs);
    const column = columnForIssue(issue, prs);
    return {
      id: issue.linearId,
      column,
      title: issue.title,
      linearId: issue.linearId,
      identifier: issue.identifier || issue.linearId,
      url: issue.url,
      stateName: issue.stateName || issue.state,
      prNumber: pr?.number ?? issue.prNumber,
      prUrl: pr?.url ?? issue.prUrl,
      prStatus: pr?.status,
      prTitle: pr?.title,
      createdAt: issue.createdAt,
    };
  });

  // Orphan open PRs with no matching issue still show on the board
  for (const pr of prs) {
    if (pr.status === "closed") continue;
    const matched = cards.some(
      (c) => c.prNumber === pr.number || c.linearId === pr.linearId,
    );
    if (matched) continue;
    cards.push({
      id: `pr_${pr.number}`,
      column: "in_review",
      title: pr.title,
      linearId: pr.linearId || `PR-${pr.number}`,
      identifier: pr.linearId,
      prNumber: pr.number,
      prUrl: pr.url,
      prStatus: pr.status,
      createdAt: pr.createdAt,
    });
  }

  return BOARD_COLUMNS.map((col) => ({
    ...col,
    cards: cards
      .filter((c) => c.column === col.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }));
}
