/**
 * Granola meeting notes — live API or seeded demo notes.
 * Docs: https://docs.granola.ai/introduction
 *
 * Env:
 *   GRANOLA_API_KEY          — Bearer grn_… (Business/Enterprise)
 *   GRANOLA_CONNECTION_ID    — optional Sprites Custom API connection id
 *   GRANOLA_WEBHOOK_SECRET   — optional whsec_… for webhook verification
 */
import {
  loadState,
  saveState,
  type MeetingNote,
} from "../lib/store.js";
import { MOCK } from "../lib/connectors.js";

const GRANOLA_API = "https://public-api.granola.ai/v1";

export function granolaConfigured(): boolean {
  return Boolean(process.env.GRANOLA_API_KEY?.trim());
}

function apiKey(): string | undefined {
  return process.env.GRANOLA_API_KEY?.trim() || undefined;
}

type GranolaListNote = {
  id: string;
  title?: string;
  summary_text?: string;
  created_at?: string;
  updated_at?: string;
  meeting_at?: string;
  calendar_event?: { id?: string; title?: string };
  attendees?: Array<{ name?: string; email?: string }>;
};

async function granolaFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const key = apiKey();
  if (!key) throw new Error("GRANOLA_API_KEY missing");

  const res = await fetch(`${GRANOLA_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Granola ${path} → ${res.status} ${text.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

function toMeetingNote(n: GranolaListNote): MeetingNote {
  return {
    id: n.id,
    title: n.title || "Untitled meeting",
    summary: n.summary_text || "(No summary yet)",
    meetingAt: n.meeting_at || n.created_at,
    calendarEventId: n.calendar_event?.id,
    url: `https://app.granola.ai/notes/${n.id}`,
    attendees: (n.attendees || [])
      .map((a) => a.name || a.email || "")
      .filter(Boolean),
    source: "granola",
    updatedAt: n.updated_at || n.created_at || new Date().toISOString(),
  };
}

export async function fetchGranolaNotes(limit = 20): Promise<MeetingNote[]> {
  if (MOCK || !granolaConfigured()) return [];

  const data = await granolaFetch<{ notes?: GranolaListNote[] }>(
    `/notes?page_size=${Math.min(limit, 30)}`,
  );
  return (data.notes || []).map(toMeetingNote);
}

export async function fetchGranolaNote(id: string): Promise<MeetingNote | null> {
  if (MOCK || !granolaConfigured()) {
    return (loadState().meetingNotes || []).find((n) => n.id === id) || null;
  }
  const n = await granolaFetch<GranolaListNote>(`/notes/${encodeURIComponent(id)}`);
  return toMeetingNote(n);
}

/** Merge live Granola notes into state (keeps seed notes if live empty). */
export async function syncMeetingNotes(): Promise<MeetingNote[]> {
  const state = loadState();
  if (MOCK || !granolaConfigured()) {
    return state.meetingNotes || [];
  }

  try {
    const live = await fetchGranolaNotes(25);
    if (!live.length) return state.meetingNotes || [];

    const byId = new Map<string, MeetingNote>();
    for (const n of state.meetingNotes || []) {
      if (n.source === "seed") byId.set(n.id, n);
    }
    for (const n of live) byId.set(n.id, n);

    state.meetingNotes = [...byId.values()].sort((a, b) =>
      (b.meetingAt || b.updatedAt).localeCompare(a.meetingAt || a.updatedAt),
    );
    saveState(state);
    return state.meetingNotes;
  } catch (err) {
    console.warn("[granola] sync failed", err);
    return state.meetingNotes || [];
  }
}

export function verifyGranolaWebhookSecret(header: string): boolean {
  const secret = process.env.GRANOLA_WEBHOOK_SECRET?.trim();
  if (!secret) return true; // open when unset (demo)
  return header === secret || header === `Bearer ${secret}`;
}

export async function handleGranolaWebhook(body: {
  event_type?: string;
  note_id?: string;
}): Promise<{ ok: boolean; note?: MeetingNote }> {
  const noteId = body.note_id;
  if (!noteId) return { ok: false };
  if (!["note.generated", "note.edited", "note.access_granted"].includes(
    body.event_type || "",
  )) {
    return { ok: true };
  }

  const note = await fetchGranolaNote(noteId);
  if (!note) return { ok: false };

  const state = loadState();
  const notes = [...(state.meetingNotes || [])];
  const idx = notes.findIndex((n) => n.id === note.id);
  if (idx >= 0) notes[idx] = note;
  else notes.unshift(note);
  state.meetingNotes = notes;
  saveState(state);
  return { ok: true, note };
}

export function listNotes(): MeetingNote[] {
  return [...(loadState().meetingNotes || [])].sort((a, b) =>
    (b.meetingAt || b.updatedAt).localeCompare(a.meetingAt || a.updatedAt),
  );
}

export function getNote(id: string): MeetingNote | undefined {
  return (loadState().meetingNotes || []).find((n) => n.id === id);
}

export function noteForCalendarEvent(
  calendarEventId: string,
): MeetingNote | undefined {
  return (loadState().meetingNotes || []).find(
    (n) => n.calendarEventId === calendarEventId,
  );
}
