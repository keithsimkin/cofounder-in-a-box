import { MOCK, gatewayJson, isLive } from "../lib/connectors.js";
import type { TrackedPr } from "../lib/store.js";

/**
 * Guardrail: this module never merges PRs.
 * openFixPr creates (or mocks) a PR and returns it with mergeBlocked: true.
 */

const NEVER_MERGE = true as const;

export async function openFixPr(opts: {
  title: string;
  body: string;
  headBranch?: string;
  baseBranch?: string;
  linearId?: string;
}): Promise<TrackedPr> {
  const repo = process.env.DEMO_REPO || "owner/ripple-demo";
  const [owner, name] = repo.split("/");
  const head = opts.headBranch || `fix/cofounder-planted-crash`;
  const base = opts.baseBranch || "main";

  if (MOCK || !isLive("github")) {
    const number = Math.floor(100 + Math.random() * 50);
    return {
      number,
      url: `https://github.com/${repo}/pull/${number}`,
      title: opts.title,
      status: "checks_green",
      linearId: opts.linearId,
      createdAt: new Date().toISOString(),
      mergeBlocked: NEVER_MERGE,
    };
  }

  // Create PR via GitHub connector — never call merge endpoint.
  const pr = await gatewayJson<{
    number: number;
    html_url: string;
    title: string;
  }>("github", `/repos/${owner}/${name}/pulls`, {
    method: "POST",
    body: JSON.stringify({
      title: opts.title,
      head,
      base,
      body:
        opts.body +
        "\n\n---\n🤖 Opened by Cofounder in a Box. **Will not merge** — waiting for human approval.",
    }),
  });

  return {
    number: pr.number,
    url: pr.html_url,
    title: pr.title,
    status: "open",
    linearId: opts.linearId,
    createdAt: new Date().toISOString(),
    mergeBlocked: NEVER_MERGE,
  };
}

export async function getPrChecks(
  prNumber: number,
): Promise<"pending" | "green" | "red"> {
  if (MOCK) return "green";
  const repo = process.env.DEMO_REPO || "owner/ripple-demo";
  const [owner, name] = repo.split("/");
  try {
    const data = await gatewayJson<{
      state?: string;
      statuses?: Array<{ state: string }>;
    }>("github", `/repos/${owner}/${name}/commits/pull/${prNumber}/status`);
    if (data.state === "success") return "green";
    if (data.state === "failure") return "red";
    return "pending";
  } catch {
    return "pending";
  }
}

/** Explicitly refuse merge attempts. */
export function mergePullRequest(): never {
  throw new Error(
    "GUARDRAIL: Cofounder never merges pull requests. Approve and merge manually.",
  );
}
