/**
 * Telegram remote control for Cofounder agents.
 * Desk = web HQ. On the go = this bot (runs on the Sprite, wakes via webhook).
 *
 * Env:
 *   TELEGRAM_BOT_TOKEN          — from @BotFather (no Sprites Telegram connector yet)
 *   TELEGRAM_ALLOWED_CHAT_IDS   — comma chat IDs; empty = deny-all except /start hint
 *   TELEGRAM_WEBHOOK_SECRET     — optional secret_token for webhook verification
 *   TELEGRAM_WEBHOOK_URL        — defaults to https://<SPRITE_URL>/api/telegram/webhook
 *   PUBLIC_URL                  — e.g. https://cofounder-b635i.sprites.app
 */
import {
  loadState,
  saveState,
  type AgentState,
  type Artifact,
} from "../lib/store.js";
import { handleChat } from "./chat.js";
import { BOTS, getBot } from "./bots.js";

const API = "https://api.telegram.org";

export type TelegramUpdate = {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number; type: string; username?: string; first_name?: string };
    from?: { id: number; username?: string; first_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { chat: { id: number }; message_id: number };
    from?: { id: number };
  };
};

type TgSession = {
  botId: string;
  topicId: string;
};

function token(): string | undefined {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || undefined;
}

export function telegramConfigured(): boolean {
  return Boolean(token());
}

function allowedChatIds(): Set<string> {
  const raw = process.env.TELEGRAM_ALLOWED_CHAT_IDS || "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function isAllowed(chatId: number | string): boolean {
  const allow = allowedChatIds();
  if (!allow.size) {
    // Fail closed unless explicitly opened for demo
    return process.env.TELEGRAM_ALLOW_ALL === "1";
  }
  return allow.has(String(chatId));
}

async function tgApi<T>(
  method: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const t = token();
  if (!t) throw new Error("TELEGRAM_BOT_TOKEN missing");
  const res = await fetch(`${API}/bot${t}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!data.ok) {
    throw new Error(data.description || `Telegram ${method} failed`);
  }
  return data.result as T;
}

export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  extra?: Record<string, unknown>,
): Promise<void> {
  const chunks = splitTelegram(text, 3900);
  for (const chunk of chunks) {
    await tgApi("sendMessage", {
      chat_id: chatId,
      text: chunk,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...extra,
    });
  }
}

function splitTelegram(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function formatArtifactsForTelegram(artifacts?: Artifact[]): string {
  if (!artifacts?.length) return "";
  const blocks: string[] = [];
  for (const a of artifacts) {
    const title = escapeHtml(a.title || a.kind);
    let block = `<b>📦 ${title}</b>`;
    if (a.subtitle) block += `\n<i>${escapeHtml(a.subtitle)}</i>`;
    if (a.badge) block += `\n<code>${escapeHtml(a.badge)}</code>`;
    if (a.rows?.length) {
      block +=
        "\n" +
        a.rows
          .map(
            (r) =>
              `• <b>${escapeHtml(r.label)}</b>: ${escapeHtml(String(r.value))}`,
          )
          .join("\n");
    }
    if (a.steps?.length) {
      block +=
        "\n" +
        a.steps
          .map(
            (s) =>
              `• ${escapeHtml(s.label)} — ${s.value}${s.pct != null ? ` (${s.pct}%)` : ""}`,
          )
          .join("\n");
    }
    if (a.items?.length) {
      block +=
        "\n" +
        a.items
          .map((it) => `${it.done ? "✅" : "○"} ${escapeHtml(it.text)}`)
          .join("\n");
    }
    if (a.body) {
      const snippet = a.body.length > 500 ? `${a.body.slice(0, 500)}…` : a.body;
      block += `\n<pre>${escapeHtml(snippet)}</pre>`;
    }
    if (a.url) block += `\n<a href="${escapeHtml(a.url)}">Open link</a>`;
    if (a.actions?.length) {
      block +=
        "\n" +
        a.actions.map((act) => `→ <code>${escapeHtml(act.prompt)}</code>`).join("\n");
    }
    blocks.push(block);
  }
  return blocks.join("\n\n");
}

function getSessions(state: AgentState): Record<string, TgSession> {
  const anyState = state as AgentState & {
    telegramSessions?: Record<string, TgSession>;
  };
  if (!anyState.telegramSessions) anyState.telegramSessions = {};
  return anyState.telegramSessions;
}

function parseBotSwitch(text: string): { botId?: string; rest: string } {
  const trimmed = text.trim();
  const use = trimmed.match(/^\/use\s+(@?#?)([\w-]+)\s*(.*)$/i);
  if (use) {
    const name = use[2].toLowerCase();
    const bot =
      BOTS.find((b) => b.id === name) ||
      BOTS.find((b) => b.handle.replace(/^[@#]/, "") === name) ||
      BOTS.find((b) => b.name.toLowerCase() === name);
    return { botId: bot?.id, rest: use[3] || "" };
  }
  const mention = trimmed.match(/^(@|#)([\w-]+)\s*(.*)$/i);
  if (mention) {
    const name = mention[2].toLowerCase();
    const bot =
      BOTS.find((b) => b.id === name) ||
      BOTS.find((b) => b.handle.replace(/^[@#]/, "") === name);
    if (bot) return { botId: bot.id, rest: mention[3] || "" };
  }
  return { rest: trimmed };
}

function helpText(): string {
  const list = BOTS.map((b) => `• <code>/use ${b.id}</code> — ${escapeHtml(b.subtitle)}`).join(
    "\n",
  );
  return [
    "<b>Cofounder on the go</b>",
    "Same agents as the desk HQ — running on your Fly Sprite.",
    "",
    list,
    "",
    "Examples:",
    "<code>/use stripe</code>",
    "<code>MRR</code>",
    "<code>@github list PRs</code>",
    "<code>/status</code>",
    "<code>/tick</code> (needs tick secret in chat once via /secret …)",
  ].join("\n");
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  opts?: { tickSecret?: string },
): Promise<{ ok: boolean; skipped?: string }> {
  if (!telegramConfigured()) return { ok: false, skipped: "not_configured" };

  if (update.callback_query) {
    const chatId = update.callback_query.message?.chat.id;
    if (chatId == null) return { ok: true };
    if (!isAllowed(chatId) && !isAllowed(update.callback_query.from?.id || "")) {
      await sendTelegramMessage(chatId, "Not authorized. Add your chat id to TELEGRAM_ALLOWED_CHAT_IDS.");
      return { ok: true, skipped: "forbidden" };
    }
    const data = update.callback_query.data || "";
    await tgApi("answerCallbackQuery", { callback_query_id: update.callback_query.id });
    // Treat callback data as a chat message
    return handleTelegramText(chatId, data, opts);
  }

  const msg = update.message;
  if (!msg?.text) return { ok: true, skipped: "no_text" };
  const chatId = msg.chat.id;
  const fromId = msg.from?.id;
  if (!isAllowed(chatId) && !(fromId != null && isAllowed(fromId))) {
    if (/^\/start\b/i.test(msg.text)) {
      await sendTelegramMessage(
        chatId,
        `Hi ${escapeHtml(msg.from?.first_name || "there")}. Your chat id is <code>${chatId}</code>.\nAdd it to <code>TELEGRAM_ALLOWED_CHAT_IDS</code> on the cofounder Sprite service, then /start again.`,
      );
    }
    return { ok: true, skipped: "forbidden" };
  }

  return handleTelegramText(chatId, msg.text, opts);
}

async function handleTelegramText(
  chatId: number,
  text: string,
  opts?: { tickSecret?: string },
): Promise<{ ok: boolean; skipped?: string }> {
  const state = loadState();
  const sessions = getSessions(state);
  const key = String(chatId);
  const session: TgSession = sessions[key] || {
    botId: "cofounder",
    topicId: "general",
  };

  const raw = text.trim();
  if (/^\/start\b/i.test(raw) || /^\/help\b/i.test(raw) || /^\/bots\b/i.test(raw)) {
    await sendTelegramMessage(chatId, helpText());
    return { ok: true };
  }

  if (/^\/secret\s+/i.test(raw)) {
    const secret = raw.replace(/^\/secret\s+/i, "").trim();
    (state as AgentState & { telegramTickSecrets?: Record<string, string> }).telegramTickSecrets =
      (state as AgentState & { telegramTickSecrets?: Record<string, string> })
        .telegramTickSecrets || {};
    (
      state as AgentState & { telegramTickSecrets?: Record<string, string> }
    ).telegramTickSecrets![key] = secret;
    sessions[key] = session;
    saveState(state);
    await sendTelegramMessage(chatId, "Tick secret saved for this chat (in Sprite data only).");
    return { ok: true };
  }

  if (/^\/status\b/i.test(raw)) {
    const bot = getBot(session.botId);
    await sendTelegramMessage(
      chatId,
      `Active agent: <b>${escapeHtml(bot.name)}</b> (<code>${bot.handle}</code>)\nThread: <code>#${escapeHtml(session.topicId)}</code>\nSprite HQ: ${process.env.PUBLIC_URL || "https://cofounder-b635i.sprites.app"}`,
    );
    // also run status through chat
  }

  let working = raw;
  if (/^\/tick\b/i.test(raw)) working = "run tick";
  if (/^\/status\b/i.test(raw)) working = "status";

  const switched = parseBotSwitch(working);
  if (switched.botId) {
    session.botId = switched.botId;
    session.topicId = getBot(switched.botId).topics?.[0]?.id || "general";
    sessions[key] = session;
    saveState(state);
    if (!switched.rest) {
      const bot = getBot(session.botId);
      await sendTelegramMessage(
        chatId,
        `Switched to <b>${escapeHtml(bot.name)}</b> ${bot.handle}.\n${escapeHtml(bot.welcome.slice(0, 280))}`,
      );
      return { ok: true };
    }
    working = switched.rest;
  }

  sessions[key] = session;
  saveState(state);

  const tickSecrets =
    (state as AgentState & { telegramTickSecrets?: Record<string, string> })
      .telegramTickSecrets || {};
  const tickSecret =
    opts?.tickSecret ||
    tickSecrets[key] ||
    process.env.TICK_SECRET ||
    "dev-tick-secret";

  await tgApi("sendChatAction", { chat_id: chatId, action: "typing" }).catch(
    () => undefined,
  );

  const result = await handleChat({
    message: working,
    botId: session.botId,
    topicId: session.topicId,
    tickSecret,
    tickAuthorized: tickSecret === (process.env.TICK_SECRET || "dev-tick-secret"),
  });

  const bot = getBot(result.botId);
  const art = formatArtifactsForTelegram(result.artifacts);
  const body = [
    `<b>${escapeHtml(bot.name)}</b> <code>${bot.handle}/#${escapeHtml(result.topicId)}</code>`,
    "",
    escapeHtml(result.reply),
    art ? `\n${art}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  await sendTelegramMessage(chatId, body);
  return { ok: true };
}

export async function setupTelegramWebhook(): Promise<string | null> {
  if (!telegramConfigured()) return null;
  const publicUrl =
    process.env.TELEGRAM_WEBHOOK_URL ||
    (process.env.PUBLIC_URL
      ? `${process.env.PUBLIC_URL.replace(/\/$/, "")}/api/telegram/webhook`
      : "https://cofounder-b635i.sprites.app/api/telegram/webhook");
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || undefined;
  await tgApi("setWebhook", {
    url: publicUrl,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: false,
  });
  console.log(`[telegram] webhook → ${publicUrl}`);
  return publicUrl;
}

export function verifyTelegramSecret(header: string | undefined): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected) return true;
  return header === expected;
}

export async function telegramStatus(): Promise<Record<string, unknown>> {
  if (!telegramConfigured()) {
    return { configured: false, reason: "TELEGRAM_BOT_TOKEN unset" };
  }
  try {
    const me = await tgApi<{ username?: string; id: number }>("getMe");
    return {
      configured: true,
      username: me.username,
      id: me.id,
      allowAll: process.env.TELEGRAM_ALLOW_ALL === "1",
      allowed: [...allowedChatIds()],
    };
  } catch (err) {
    return {
      configured: true,
      error: err instanceof Error ? err.message : "getMe failed",
    };
  }
}
