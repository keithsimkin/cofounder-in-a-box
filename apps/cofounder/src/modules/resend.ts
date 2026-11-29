/**
 * Resend via Sprites connector.
 * Guardrail: never send from tick/cron. Only sendEmail() after an explicit
 * human "send" command on an approved draft.
 */

import { MOCK, gatewayJson, isLive } from "../lib/connectors.js";
import type { Draft } from "../lib/store.js";

export type ResendSendResult = {
  ok: boolean;
  id?: string;
  mock?: boolean;
  error?: string;
};

export function resendConfigured(): boolean {
  return isLive("resend");
}

export async function sendViaResend(opts: {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  from?: string;
}): Promise<ResendSendResult> {
  const from =
    opts.from ||
    process.env.RESEND_FROM ||
    "Cofounder <onboarding@resend.dev>";
  const to = Array.isArray(opts.to) ? opts.to : [opts.to];

  if (MOCK || !isLive("resend")) {
    console.log("[mock resend] would send", { from, to, subject: opts.subject });
    return {
      ok: true,
      mock: true,
      id: `mock_${Date.now()}`,
    };
  }

  try {
    const data = await gatewayJson<{ id?: string }>("resend", "/emails", {
      method: "POST",
      body: JSON.stringify({
        from,
        to,
        subject: opts.subject,
        text: opts.text,
        html: opts.html || `<pre style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(opts.text)}</pre>`,
      }),
    });
    return { ok: true, id: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Resend send failed",
    };
  }
}

export async function sendApprovedDraft(
  draft: Draft,
  to: string,
): Promise<ResendSendResult> {
  if (draft.status !== "approved") {
    return {
      ok: false,
      error: "Draft must be approved before Resend will send it.",
    };
  }
  return sendViaResend({
    to,
    subject: draft.title,
    text: draft.body,
  });
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
