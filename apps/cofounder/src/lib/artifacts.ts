/** Structured chat artifacts — agents release these, not only prose. */

export type ArtifactKind =
  | "metrics"
  | "funnel"
  | "pr"
  | "issue"
  | "draft"
  | "briefing"
  | "checklist"
  | "table"
  | "actions"
  | "connector"
  | "calendar";

export type Artifact = {
  kind: ArtifactKind;
  title?: string;
  subtitle?: string;
  /** Key-value rows for metrics / tables */
  rows?: Array<{
    label: string;
    value: string;
    tone?: "ok" | "warn" | "bad" | "muted";
    href?: string;
    hint?: string;
    actionLabel?: string;
    actionPrompt?: string;
  }>;
  /** Funnel steps */
  steps?: Array<{ label: string; value: number; pct?: number }>;
  /** Checklist items */
  items?: Array<{ text: string; done?: boolean }>;
  /** Call-to-action chips */
  actions?: Array<{ label: string; prompt: string; primary?: boolean }>;
  /** Links */
  url?: string;
  badge?: string;
  badgeTone?: "ok" | "warn" | "bad" | "muted";
  body?: string;
  meta?: Record<string, string | number | boolean | null | undefined>;
};

export function metricsArtifact(
  title: string,
  rows: Artifact["rows"],
  actions?: Artifact["actions"],
): Artifact {
  return { kind: "metrics", title, rows, actions };
}

export function funnelArtifact(
  title: string,
  steps: NonNullable<Artifact["steps"]>,
): Artifact {
  const top = steps[0]?.value || 1;
  return {
    kind: "funnel",
    title,
    steps: steps.map((s) => ({
      ...s,
      pct: Math.round((s.value / top) * 100),
    })),
  };
}

export function prArtifact(opts: {
  number: number;
  title: string;
  url: string;
  status: string;
  linearId?: string;
}): Artifact {
  return {
    kind: "pr",
    title: `#${opts.number} ${opts.title}`,
    subtitle: opts.linearId ? `Linear ${opts.linearId}` : "GitHub · never-merge",
    url: opts.url,
    badge: opts.status === "checks_green" ? "checks green" : opts.status,
    badgeTone: opts.status === "checks_green" ? "ok" : "warn",
    actions: [
      { label: "Try merge (blocked)", prompt: "try merge" },
      { label: "List PRs", prompt: "list PRs" },
    ],
    meta: { number: opts.number, mergeBlocked: true },
  };
}

export function issueArtifact(opts: {
  title: string;
  linearId: string;
  url?: string;
  prUrl?: string;
}): Artifact {
  return {
    kind: "issue",
    title: opts.title,
    subtitle: opts.linearId,
    url: opts.url,
    badge: opts.prUrl ? "PR linked" : "open",
    badgeTone: opts.prUrl ? "ok" : "warn",
    actions: opts.prUrl
      ? [{ label: "Open @github", prompt: "list PRs" }]
      : [{ label: "What broke?", prompt: "what broke?" }],
  };
}

export function issueListArtifact(
  issues: Array<{
    title: string;
    linearId: string;
    url?: string;
    prUrl?: string;
    stateName?: string;
  }>,
): Artifact {
  return {
    kind: "table",
    title: "Linear issues",
    subtitle: `${issues.length} tracked`,
    rows: issues.map((i) => ({
      label: i.linearId,
      value: i.title,
      hint: [i.stateName, i.prUrl ? "PR linked" : null].filter(Boolean).join(" · ") || undefined,
      href: i.url,
      tone: i.prUrl ? "ok" : "muted",
      actionLabel: i.prUrl ? "Open PR" : "Fix this",
      actionPrompt: i.prUrl
        ? `@github status on ${i.linearId}`
        : `@github open fix for ${i.linearId}`,
    })),
    actions: [
      { label: "What's blocking?", prompt: "@linear what is blocking ship?", primary: true },
      { label: "Fix top issue", prompt: "@github open fix for top issue" },
    ],
  };
}

export function prListArtifact(
  prs: Array<{
    number: number;
    title: string;
    url: string;
    status: string;
    linearId?: string;
  }>,
): Artifact {
  return {
    kind: "table",
    title: "Pull requests",
    subtitle: `${prs.length} open · never merges`,
    rows: prs.map((p) => ({
      label: `#${p.number}`,
      value: p.title,
      hint: [String(p.status).replaceAll("_", " "), p.linearId]
        .filter(Boolean)
        .join(" · ") || undefined,
      href: p.url,
      tone: p.status === "checks_green" ? "ok" : "warn",
      actionLabel: "Status",
      actionPrompt: `@github status on PR #${p.number}`,
    })),
    actions: [
      {
        label: "Open fix for top issue",
        prompt: "@github open fix for top issue",
        primary: true,
      },
      { label: "Try merge (blocked)", prompt: "try merge" },
      { label: "Linear issues", prompt: "@linear list open issues" },
    ],
  };
}

export function draftArtifact(opts: {
  id: string;
  type: string;
  title: string;
  body: string;
  status: string;
}): Artifact {
  return {
    kind: "draft",
    title: opts.title,
    subtitle: `${opts.type.replaceAll("_", " ")} · ${opts.status}`,
    body: opts.body.slice(0, 480),
    badge: opts.status,
    badgeTone:
      opts.status === "approved"
        ? "ok"
        : opts.status === "rejected"
          ? "bad"
          : "warn",
    actions:
      opts.status === "pending"
        ? [
            { label: "Approve", prompt: `approve ${opts.type.includes("investor") ? "investor" : opts.type.includes("linkedin") ? "post" : "newsletter"}`, primary: true },
            { label: "Reject", prompt: `reject ${opts.type.includes("investor") ? "investor" : "newsletter"}` },
          ]
        : opts.status === "approved"
          ? [{ label: "Send via Resend", prompt: "send to delivered@resend.dev", primary: true }]
          : [],
    meta: { id: opts.id },
  };
}

export function briefingArtifact(text: string): Artifact {
  return {
    kind: "briefing",
    title: "Daily cofounder briefing",
    body: text.slice(0, 1600),
    badge: "agent tick",
    badgeTone: "ok",
    actions: [
      { label: "Run tick again", prompt: "run tick", primary: true },
      { label: "Show drafts", prompt: "show drafts" },
    ],
  };
}

export function checklistArtifact(
  title: string,
  items: NonNullable<Artifact["items"]>,
): Artifact {
  return { kind: "checklist", title, items };
}

export function actionsArtifact(
  title: string,
  actions: NonNullable<Artifact["actions"]>,
): Artifact {
  return { kind: "actions", title, actions };
}

export function connectorArtifact(
  title: string,
  rows: Artifact["rows"],
): Artifact {
  return { kind: "connector", title, rows };
}

export function calendarArtifact(opts: {
  title: string;
  subtitle?: string;
  events: Array<{
    when: string;
    title: string;
    where?: string;
    status?: string;
  }>;
  actions?: Artifact["actions"];
}): Artifact {
  return {
    kind: "calendar",
    title: opts.title,
    subtitle: opts.subtitle,
    badge: `${opts.events.length} event${opts.events.length === 1 ? "" : "s"}`,
    badgeTone: opts.events.length ? "ok" : "muted",
    rows: opts.events.map((e) => ({
      label: e.when,
      value: e.where ? `${e.title} · ${e.where}` : e.title,
      tone: e.status === "canceled" ? "muted" : e.status === "conflict" ? "warn" : "ok",
    })),
    actions: opts.actions,
  };
}
