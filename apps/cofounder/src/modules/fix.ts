/**
 * Milestone E — reproduce → patch → open PR.
 *
 * Live path (when MOCK_CONNECTORS is unset and coding CLI is present):
 * 1. Clone DEMO_REPO into a workdir on the Sprite
 * 2. `sprite-env checkpoints create` before edits
 * 3. Invoke preinstalled Claude Code / Codex / Grok with a narrow prompt
 * 4. Commit + open PR via GitHub connector (never merge)
 *
 * Hackathon demo uses MOCK_CONNECTORS=1: openFixPr() returns a realistic
 * never-merge PR linked to the Linear issue so the video loop still works.
 */
import { openFixPr } from "./github.js";
import type { TrackedIssue, TrackedPr } from "../lib/store.js";
import { MOCK } from "../lib/connectors.js";

export async function reproduceAndOpenPr(issue: TrackedIssue): Promise<{
  pr: TrackedPr;
  mode: "mock" | "agent";
  note: string;
}> {
  if (MOCK) {
    const pr = await openFixPr({
      title: `fix: ${issue.title.slice(0, 72)}`,
      body: [
        `Addresses \`${issue.fingerprint}\`.`,
        "",
        `Linear: ${issue.url ?? issue.linearId}`,
        "",
        "Proposed change: guard `computeMrr()` against non-finite results.",
        "",
        "Opened by Cofounder — **will not merge**.",
      ].join("\n"),
      linearId: issue.linearId,
    });
    return {
      pr,
      mode: "mock",
      note: "MOCK_CONNECTORS — PR stubbed. Unset mock + attach GitHub connector for live agent PR.",
    };
  }

  // Live: coding agent is expected to have already pushed a fix branch.
  // This module opens the PR through the connector and never merges.
  const pr = await openFixPr({
    title: `fix: ${issue.title.slice(0, 72)}`,
    body: [
      `Linear: ${issue.url ?? issue.linearId}`,
      "",
      "Agent-authored fix. Cofounder will **not** merge — waiting for human approval.",
    ].join("\n"),
    linearId: issue.linearId,
  });
  return {
    pr,
    mode: "agent",
    note: "PR opened via GitHub connector. Merge blocked by guardrail.",
  };
}
