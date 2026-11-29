import type { AgentState, Draft, MetricsSnapshot } from "../lib/store.js";
import { uid } from "../lib/store.js";
import { formatMetricsReport } from "./metrics.js";
import { MOCK, gatewayJson } from "../lib/connectors.js";

export function composeBriefing(state: AgentState): string {
  const metrics = state.latestMetrics;
  const metricsBlock = metrics
    ? formatMetricsReport(metrics, state.previousMetrics)
    : "No metrics yet.";

  const newIssues = state.issues.slice(-5);
  const openPrs = state.prs.filter((p) => p.status !== "closed");
  const pendingDrafts = state.drafts.filter((d) => d.status === "pending");

  return [
    `# Cofounder briefing — ${new Date().toUTCString()}`,
    "",
    "## Business metrics (demo / test-mode)",
    metricsBlock,
    "",
    "## What broke",
    newIssues.length
      ? newIssues
          .map(
            (i) =>
              `- ${i.title}${i.url ? ` — ${i.url}` : ""} (id ${i.linearId})`,
          )
          .join("\n")
      : "- No new Linear issues this tick.",
    "",
    "## What it fixed (PRs — not merged)",
    openPrs.length
      ? openPrs
          .map(
            (p) =>
              `- #${p.number} ${p.title} — ${p.url} [${p.status}] ⛔ merge blocked`,
          )
          .join("\n")
      : "- No open fix PRs.",
    "",
    "## Needs your approval",
    pendingDrafts.length
      ? pendingDrafts.map((d) => `- [${d.type}] ${d.title} (\`${d.id}\`)`).join("\n")
      : "- No drafts waiting.",
    "",
    "_Daily briefing may post to Slack. Newsletter / investor update are never sent without Approve._",
  ].join("\n");
}

export function ensureGrowthDrafts(
  state: AgentState,
  metrics: MetricsSnapshot,
): Draft[] {
  const created: Draft[] = [];
  const hasNewsletter = state.drafts.some(
    (d) => d.type === "newsletter" && d.status === "pending",
  );
  const hasInvestor = state.drafts.some(
    (d) => d.type === "investor_update" && d.status === "pending",
  );

  if (!hasNewsletter) {
    created.push({
      id: uid("draft"),
      type: "newsletter",
      title: "Weekly Ripple — what shipped",
      body: [
        "Hey founders,",
        "",
        "This week the cofounder agent filed product health issues from PostHog and opened fix PRs (waiting on your merge).",
        "",
        `Downloads (7d): ${metrics.downloads7d}. WAU: ${metrics.wau}.`,
        "",
        "— Ripple",
        "",
        "[DRAFT — not sent]",
      ].join("\n"),
      status: "pending",
      createdAt: new Date().toISOString(),
    });
  }

  if (!hasInvestor) {
    created.push({
      id: uid("draft"),
      type: "investor_update",
      title: "Investor update — metrics + product health",
      body: [
        "Investor update (draft)",
        "",
        `MRR: $${metrics.mrr}`,
        `ARR (run rate): $${metrics.arr}`,
        `Logo churn (7d): ${(metrics.churnLogo * 100).toFixed(1)}%`,
        `Downloads 24h / 7d: ${metrics.downloads24h} / ${metrics.downloads7d}`,
        `WAU / MAU: ${metrics.wau} / ${metrics.mau}`,
        "",
        `New exceptions tracked: ${metrics.exceptionsNew}`,
        "Fix PRs opened; none merged without founder approval.",
        "",
        "[DRAFT — not sent]",
      ].join("\n"),
      status: "pending",
      createdAt: new Date().toISOString(),
    });
  }

  return created;
}

export async function postBriefingToSlack(text: string): Promise<boolean> {
  if (MOCK) {
    console.log("[mock slack] briefing posted:\n", text.slice(0, 400));
    return true;
  }
  const channel = process.env.SLACK_CHANNEL_ID;
  if (!channel) return false;
  // Prefer Slack Bot connector; gatewayPathProvider maps slack → slack_bot when present.
  try {
    await gatewayJson("slack_bot", "/api/chat.postMessage", {
      method: "POST",
      body: JSON.stringify({ channel, text: text.slice(0, 3500) }),
    });
    return true;
  } catch {
    try {
      await gatewayJson("slack", "/api/chat.postMessage", {
        method: "POST",
        body: JSON.stringify({ channel, text: text.slice(0, 3500) }),
      });
      return true;
    } catch {
      return false;
    }
  }
}
