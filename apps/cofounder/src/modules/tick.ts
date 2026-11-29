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
  briefingArtifact,
  draftArtifact,
  issueArtifact,
  metricsArtifact,
  prArtifact,
} from "../lib/artifacts.js";
import { collectMetrics } from "./metrics.js";
import {
  ensureLinearIssue,
  commentOnIssue,
  syncLinearIssueStates,
} from "./linear.js";
import { openFixPr, getPrChecks } from "./github.js";
import {
  composeBriefing,
  ensureGrowthDrafts,
  postBriefingToSlack,
} from "./briefing.js";
import { ensureDemoSeed } from "./seed.js";
import { syncMeetingNotes } from "./granola.js";
import { buildBoard } from "./board.js";

export type TickResult = {
  ok: true;
  briefing: string;
  metricsAt: string;
  issuesCreated: number;
  prsOpened: number;
  draftsCreated: number;
  slackPosted: boolean;
};

function appendArtifactMessage(
  state: AgentState,
  botId: string,
  topicId: string,
  name: string,
  body: string,
  artifacts: Artifact[],
  at: string,
) {
  const key = threadKey(botId, topicId);
  const thread: ThreadMessage[] = state.threads[key]
    ? [...state.threads[key]]
    : [];
  thread.push({
    id: uid("msg"),
    botId,
    topicId,
    role: "assistant",
    name,
    body,
    at,
    artifacts,
  });
  state.threads[key] = thread.slice(-80);
}

export async function runTick(): Promise<TickResult> {
  let state = ensureDemoSeed(loadState());
  saveState(state);
  state = loadState();

  const { snapshot, exceptions } = await collectMetrics();

  if (state.latestMetrics) {
    state.previousMetrics = state.latestMetrics;
  }
  state.latestMetrics = snapshot;

  let issuesCreated = 0;
  let prsOpened = 0;

  for (const signal of exceptions) {
    const { issue, created } = await ensureLinearIssue(signal, state.issues);
    if (created) {
      state.issues.push(issue);
      issuesCreated += 1;
    }

    const alreadyPr = state.prs.find((p) => p.linearId === issue.linearId);
    if (!alreadyPr) {
      const pr = await openFixPr({
        title: `fix: ${signal.message.slice(0, 72)}`,
        body: [
          `Fixes planted crash related to \`${signal.fingerprint}\`.`,
          "",
          `Linear: ${issue.url ?? issue.linearId}`,
          `PostHog: ${signal.url}`,
          "",
          "Proposed change: guard `computeMrr()` against non-finite results and return cents/100 correctly.",
        ].join("\n"),
        linearId: issue.linearId,
      });
      state.prs.push(pr);
      prsOpened += 1;
      issue.prUrl = pr.url;
      issue.prNumber = pr.number;
      issue.state = "started";
      issue.stateName = "In Progress";

      const checks = await getPrChecks(pr.number);
      if (checks === "green") pr.status = "checks_green";

      await commentOnIssue(
        issue.linearId,
        checks === "green"
          ? `Fix PR opened: ${pr.url}\n\nChecks green — waiting for your merge. Cofounder will **not** merge.`
          : `Fix PR opened: ${pr.url}\n\nChecks running. Cofounder will **not** merge.`,
      );
    }
  }

  state.issues = await syncLinearIssueStates(state.issues);
  saveState(state);
  await syncMeetingNotes();
  state = loadState();
  // restore metrics written before granola sync reloaded disk
  if (state.latestMetrics?.at !== snapshot.at) {
    state.previousMetrics = state.latestMetrics;
    state.latestMetrics = snapshot;
  }

  const newDrafts = ensureGrowthDrafts(state, snapshot);
  state.drafts.push(...newDrafts);

  const briefing = composeBriefing(state);
  state.lastBriefing = briefing;
  state.lastTickAt = new Date().toISOString();

  const slackPosted = await postBriefingToSlack(briefing).catch((err) => {
    console.warn("slack post failed", err);
    return false;
  });

  const at = state.lastTickAt;

  appendArtifactMessage(
    state,
    "cofounder",
    "daily-briefing",
    "Cofounder",
    "Tick complete — briefing + metrics artifacts released.",
    [
      briefingArtifact(briefing),
      metricsArtifact("Post-tick metrics", [
        { label: "MRR", value: `$${snapshot.mrr.toFixed(2)}`, tone: "ok" },
        { label: "WAU", value: String(snapshot.wau) },
        {
          label: "Exceptions",
          value: String(snapshot.exceptionsNew),
          tone: snapshot.exceptionsNew ? "bad" : "ok",
        },
        { label: "Issues +", value: String(issuesCreated) },
        { label: "PRs +", value: String(prsOpened) },
        { label: "Drafts +", value: String(newDrafts.length) },
      ]),
    ],
    at,
  );

  appendArtifactMessage(
    state,
    "stripe",
    "general",
    "Stripe",
    "Metrics refreshed from Stripe connector / fixtures.",
    [
      metricsArtifact("Stripe", [
        { label: "MRR", value: `$${snapshot.mrr.toFixed(2)}` },
        { label: "ARR", value: `$${snapshot.arr.toFixed(2)}` },
        {
          label: "Churn",
          value: `${(snapshot.churnLogo * 100).toFixed(1)}%`,
          tone: "warn",
        },
      ]),
    ],
    at,
  );

  for (const pr of state.prs.slice(-3)) {
    appendArtifactMessage(
      state,
      "github",
      "open-prs",
      "GitHub",
      `Fix PR #${pr.number} tracked — merge blocked.`,
      [
        prArtifact({
          number: pr.number,
          title: pr.title,
          url: pr.url,
          status: pr.status,
          linearId: pr.linearId,
        }),
      ],
      at,
    );
  }

  for (const issue of state.issues.slice(-3)) {
    appendArtifactMessage(
      state,
      "linear",
      "open-issues",
      "Linear",
      `Issue ${issue.linearId} tracked.`,
      [
        issueArtifact({
          title: issue.title,
          linearId: issue.linearId,
          url: issue.url,
          prUrl: issue.prUrl,
        }),
      ],
      at,
    );
  }

  for (const d of newDrafts) {
    appendArtifactMessage(
      state,
      "email",
      "inbox",
      "Resend",
      `New draft ready for approval: ${d.title}`,
      [
        draftArtifact({
          id: d.id,
          type: d.type,
          title: d.title,
          body: d.body,
          status: d.status,
        }),
      ],
      at,
    );
  }

  if (slackPosted) {
    appendArtifactMessage(
      state,
      "slack",
      "briefing-delivery",
      "Slack",
      "Posted daily briefing via Slack Bot connector.",
      [briefingArtifact(briefing.slice(0, 900))],
      at,
    );
  }

  saveState(state);

  return {
    ok: true,
    briefing,
    metricsAt: snapshot.at,
    issuesCreated,
    prsOpened,
    draftsCreated: newDrafts.length,
    slackPosted,
  };
}

export function getPublicState(): AgentState & {
  board: ReturnType<typeof buildBoard>;
} {
  const before = loadState();
  const seeded = ensureDemoSeed(before);
  if (
    seeded.demoSeedVersion !== before.demoSeedVersion ||
    Object.keys(before.threads || {}).length === 0
  ) {
    saveState(seeded);
  }
  const state = loadState();
  return { ...state, board: buildBoard(state) };
}
