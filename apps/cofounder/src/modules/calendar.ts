/**
 * Calendar management agent — Sprite-local agenda with optional Google Calendar
 * via Custom API connector (CALENDAR_CONNECTION_ID / GOOGLE_CALENDAR_CONNECTION_ID).
 */
import {
  loadState,
  saveState,
  uid,
  type CalendarEvent,
} from "../lib/store.js";
import { MOCK, gatewayJson, isLive } from "../lib/connectors.js";
import { calendarArtifact, type Artifact } from "../lib/artifacts.js";

export function calendarLive(): boolean {
  return (
    !MOCK &&
    Boolean(
      process.env.CALENDAR_CONNECTION_ID ||
        process.env.GOOGLE_CALENDAR_CONNECTION_ID ||
        isLive("custom_api"),
    ) &&
    Boolean(process.env.GOOGLE_CALENDAR_ID || process.env.CALENDAR_ID)
  );
}

function dayBounds(d = new Date()): { start: Date; end: Date } {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

function weekBounds(d = new Date()): { start: Date; end: Date } {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const day = start.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + mondayOffset);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
}

export function formatWhen(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function listEvents(range: "today" | "week" | "all" = "week"): CalendarEvent[] {
  const state = loadState();
  const events = (state.calendar || []).filter((e) => e.status !== "canceled");
  if (range === "all") {
    return [...events].sort((a, b) => a.start.localeCompare(b.start));
  }
  const { start, end } = range === "today" ? dayBounds() : weekBounds();
  return events
    .filter((e) => {
      const s = new Date(e.start).getTime();
      return s >= start.getTime() && s < end.getTime();
    })
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function findConflicts(start: string, end: string, ignoreId?: string): CalendarEvent[] {
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  return listEvents("all").filter((ev) => {
    if (ignoreId && ev.id === ignoreId) return false;
    const a = new Date(ev.start).getTime();
    const b = new Date(ev.end).getTime();
    return a < e && b > s;
  });
}

export function scheduleEvent(opts: {
  title: string;
  start: string;
  end?: string;
  where?: string;
  attendees?: string[];
  notes?: string;
}): { event: CalendarEvent; conflicts: CalendarEvent[] } {
  const start = new Date(opts.start);
  const end = opts.end
    ? new Date(opts.end)
    : new Date(start.getTime() + 60 * 60_000);
  const event: CalendarEvent = {
    id: uid("cal"),
    title: opts.title,
    start: start.toISOString(),
    end: end.toISOString(),
    where: opts.where,
    attendees: opts.attendees,
    notes: opts.notes,
    status: "confirmed",
    source: "sprite",
    createdAt: new Date().toISOString(),
  };
  const conflicts = findConflicts(event.start, event.end);
  const state = loadState();
  state.calendar = state.calendar || [];
  state.calendar.push(event);
  saveState(state);
  return { event, conflicts };
}

export function cancelEvent(needle: string): CalendarEvent | null {
  const state = loadState();
  const lower = needle.toLowerCase();
  const match =
    (state.calendar || []).find((e) => e.id === needle) ||
    (state.calendar || [])
      .filter((e) => e.status !== "canceled")
      .find((e) => e.title.toLowerCase().includes(lower));
  if (!match) return null;
  match.status = "canceled";
  saveState(state);
  return match;
}

export function agendaArtifact(
  title: string,
  events: CalendarEvent[],
  subtitle?: string,
): Artifact {
  return calendarArtifact({
    title,
    subtitle: subtitle || (calendarLive() ? "Google + Sprite" : "Sprite calendar"),
    events: events.map((e) => ({
      when: formatWhen(e.start),
      title: e.title,
      where: e.where,
      status: e.status,
    })),
    actions: [
      { label: "Today", prompt: "today", primary: true },
      { label: "This week", prompt: "this week" },
      { label: "Schedule 1:1", prompt: "schedule investor sync tomorrow 10am" },
    ],
  });
}

/** Soft parse: "schedule X tomorrow 3pm" / "schedule X friday 14:00 for 30m" */
export function parseScheduleCommand(message: string): {
  title: string;
  start: Date;
  end: Date;
  where?: string;
} | null {
  const lower = message.toLowerCase();
  if (!/\bschedule\b|\bbook\b|\badd event\b|\bblock\b/.test(lower)) return null;

  let working = message
    .replace(/^(please\s+)?(schedule|book|add event|block)\s+/i, "")
    .trim();
  if (!working) return null;

  const whereMatch = working.match(/\bat\s+([^,]+?)(?=\s+(?:tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d)|$)/i);
  let where: string | undefined;
  if (whereMatch) {
    where = whereMatch[1].trim();
    working = working.replace(whereMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  const now = new Date();
  let day = new Date(now);
  if (/\btomorrow\b/i.test(working)) {
    day.setDate(day.getDate() + 1);
    working = working.replace(/\btomorrow\b/i, "").trim();
  } else if (/\btoday\b/i.test(working)) {
    working = working.replace(/\btoday\b/i, "").trim();
  } else {
    const days = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    for (let i = 0; i < days.length; i++) {
      if (new RegExp(`\\b${days[i]}\\b`, "i").test(working)) {
        const diff = (i - day.getDay() + 7) % 7 || 7;
        day.setDate(day.getDate() + diff);
        working = working.replace(new RegExp(`\\b${days[i]}\\b`, "i"), "").trim();
        break;
      }
    }
  }

  let hour = 10;
  let minute = 0;
  const time12 = working.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  const time24 = working.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (time12) {
    hour = Number(time12[1]) % 12;
    if (/pm/i.test(time12[3])) hour += 12;
    minute = Number(time12[2] || 0);
    working = working.replace(time12[0], "").trim();
  } else if (time24) {
    hour = Number(time24[1]);
    minute = Number(time24[2]);
    working = working.replace(time24[0], "").trim();
  }

  let durationMin = 60;
  const dur = working.match(/\bfor\s+(\d+)\s*(m|min|mins|minutes|h|hr|hours)?\b/i);
  if (dur) {
    const n = Number(dur[1]);
    durationMin = /h/i.test(dur[2] || "") ? n * 60 : n;
    working = working.replace(dur[0], "").trim();
  }

  const title = working.replace(/^[:\-\s]+/, "").replace(/\s+/g, " ").trim() || "Meeting";
  day.setHours(hour, minute, 0, 0);
  const end = new Date(day.getTime() + durationMin * 60_000);
  return { title, start: day, end, where };
}

export async function tryPullGoogleCalendar(): Promise<CalendarEvent[]> {
  if (!calendarLive()) return [];
  const calId = encodeURIComponent(
    process.env.GOOGLE_CALENDAR_ID || process.env.CALENDAR_ID || "primary",
  );
  const timeMin = new Date().toISOString();
  const timeMax = new Date(Date.now() + 7 * 86400_000).toISOString();
  try {
    // Custom API connector named/pointed at Google Calendar v3
    const data = await gatewayJson<{
      items?: Array<{
        id?: string;
        summary?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
        location?: string;
        status?: string;
      }>;
    }>("custom_api", `/calendars/${calId}/events?timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true&orderBy=startTime`, {
      method: "GET",
    });
    return (data.items || []).map((item) => ({
      id: item.id || uid("gcal"),
      title: item.summary || "(no title)",
      start: item.start?.dateTime || item.start?.date || new Date().toISOString(),
      end: item.end?.dateTime || item.end?.date || new Date().toISOString(),
      where: item.location,
      status: item.status === "cancelled" ? "canceled" : "confirmed",
      source: "google" as const,
      createdAt: new Date().toISOString(),
    }));
  } catch (err) {
    console.warn("[calendar] google pull failed", err);
    return [];
  }
}
