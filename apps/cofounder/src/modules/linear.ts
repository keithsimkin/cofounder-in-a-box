import { MOCK, gatewayJson, isLive } from "../lib/connectors.js";
import type { TrackedIssue } from "../lib/store.js";
import { uid } from "../lib/store.js";
import { mapLinearStateName } from "./board.js";

export type ExceptionSignal = {
  fingerprint: string;
  message: string;
  count: number;
  url: string;
};

type LinearCreateResult = {
  id: string;
  identifier?: string;
  url?: string;
  title: string;
};

export async function ensureLinearIssue(
  signal: ExceptionSignal,
  existing: TrackedIssue[],
): Promise<{ issue: TrackedIssue; created: boolean }> {
  const found = existing.find((i) => i.fingerprint === signal.fingerprint);
  if (found) return { issue: found, created: false };

  if (MOCK || !isLive("linear")) {
    const id = uid("lin");
    const issue: TrackedIssue = {
      fingerprint: signal.fingerprint,
      linearId: id,
      identifier: id,
      title: `[PostHog] ${signal.message.slice(0, 80)}`,
      url: `https://linear.app/demo/issue/${id}`,
      createdAt: new Date().toISOString(),
      state: "triage",
      stateName: "Triage",
    };
    return { issue, created: true };
  }

  const teamId = process.env.LINEAR_TEAM_ID;
  if (!teamId) throw new Error("LINEAR_TEAM_ID required for live Linear");

  const title = `[PostHog] ${signal.message.slice(0, 80)}`;
  const description = [
    `**Fingerprint:** \`${signal.fingerprint}\``,
    `**Count:** ${signal.count}`,
    `**PostHog:** ${signal.url}`,
    "",
    "Filed automatically by Cofounder in a Box. A fix PR may follow — it will **not** be merged without approval.",
  ].join("\n");

  const result = await gatewayJson<{
    data?: {
      issueCreate?: {
        success: boolean;
        issue?: { id: string; identifier: string; url: string; title: string };
      };
    };
  }>("linear", "/graphql", {
    method: "POST",
    body: JSON.stringify({
      query: `mutation IssueCreate($input: IssueCreateInput!) {
        issueCreate(input: $input) {
          success
          issue { id identifier url title }
        }
      }`,
      variables: {
        input: { teamId, title, description },
      },
    }),
  });

  const created = result.data?.issueCreate?.issue;
  if (!created) throw new Error("Linear issueCreate failed");

  const issue: TrackedIssue = {
    fingerprint: signal.fingerprint,
    linearId: created.id,
    identifier: created.identifier,
    title: created.title || title,
    url: created.url,
    createdAt: new Date().toISOString(),
    state: "triage",
    stateName: "Triage",
  };
  return { issue, created: true };
}

export async function commentOnIssue(
  linearId: string,
  body: string,
): Promise<void> {
  if (MOCK) {
    console.log(`[mock linear] comment on ${linearId}: ${body.slice(0, 120)}`);
    return;
  }
  await gatewayJson("linear", "/graphql", {
    method: "POST",
    body: JSON.stringify({
      query: `mutation CommentCreate($input: CommentCreateInput!) {
        commentCreate(input: $input) { success }
      }`,
      variables: { input: { issueId: linearId, body } },
    }),
  });
}

/** Refresh workflow state for tracked issues from Linear. */
export async function syncLinearIssueStates(
  issues: TrackedIssue[],
): Promise<TrackedIssue[]> {
  if (!issues.length || MOCK || !isLive("linear")) return issues;

  const ids = issues.map((i) => i.linearId).filter(Boolean);
  if (!ids.length) return issues;

  try {
    const result = await gatewayJson<{
      data?: {
        issues?: {
          nodes?: Array<{
            id: string;
            identifier: string;
            title: string;
            url: string;
            state?: { name?: string; type?: string };
          }>;
        };
      };
    }>("linear", "/graphql", {
      method: "POST",
      body: JSON.stringify({
        query: `query IssuesById($filter: IssueFilter) {
          issues(filter: $filter, first: 50) {
            nodes {
              id identifier title url
              state { name type }
            }
          }
        }`,
        variables: {
          filter: { id: { in: ids } },
        },
      }),
    });

    const nodes = result.data?.issues?.nodes || [];
    const byId = new Map(nodes.map((n) => [n.id, n]));

    return issues.map((issue) => {
      const n = byId.get(issue.linearId);
      if (!n) return issue;
      return {
        ...issue,
        title: n.title || issue.title,
        url: n.url || issue.url,
        identifier: n.identifier || issue.identifier,
        state: mapLinearStateName(n.state?.name, n.state?.type),
        stateName: n.state?.name || issue.stateName,
      };
    });
  } catch (err) {
    console.warn("[linear] state sync failed", err);
    return issues;
  }
}

export type { LinearCreateResult };
