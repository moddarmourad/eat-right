/** A member's day plan as the server keeps it: just enough to send notifications on time. */

export const AGENDA_TYPES = ["walk", "workout", "meal", "shake", "water", "stretch", "sleep", "weigh", "pill", "custom"] as const;
export type AgendaType = (typeof AGENDA_TYPES)[number];

export interface AgendaEvent {
  id: string; type: AgendaType; title: string; time: string; minutes: number; days: number[]; remind: number; on: boolean; date?: string;
}

const EMOJI: Record<AgendaType, string> = {
  walk: "🚶", workout: "🥊", meal: "🍽️", shake: "🥤", water: "💧", stretch: "🧘", sleep: "😴", weigh: "⚖️", pill: "💊", custom: "⭐",
};

export function cleanEvents(input: unknown): AgendaEvent[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 40).flatMap((raw): AgendaEvent[] => {
    const e = (raw ?? {}) as Record<string, unknown>;
    const type = AGENDA_TYPES.includes(e.type as AgendaType) ? (e.type as AgendaType) : null;
    const time = typeof e.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time) ? e.time : null;
    const id = typeof e.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(e.id) ? e.id : null;
    const days = Array.isArray(e.days) ? [...new Set(e.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
    if (!type || !time || !id || !days.length) return [];
    const title = typeof e.title === "string" ? e.title.replace(/[<>]/g, "").trim().slice(0, 40) : "";
    const minutes = Number.isFinite(Number(e.minutes)) ? Math.min(600, Math.max(0, Math.round(Number(e.minutes)))) : 0;
    const remind = Number.isFinite(Number(e.remind)) ? Math.min(120, Math.max(-1, Math.round(Number(e.remind)))) : -1;
    const date = typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : undefined;
    return [{ id, type, title: title || type, time, minutes, days, remind, on: e.on !== false, ...(date ? { date } : {}) }];
  });
}

export function cleanDone(input: unknown): Record<string, Record<string, true>> {
  const out: Record<string, Record<string, true>> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [date, ids] of Object.entries(input).slice(0, 4)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !ids || typeof ids !== "object") continue;
    out[date] = {};
    for (const [id, v] of Object.entries(ids as Record<string, unknown>).slice(0, 40)) if (v === true && /^[A-Za-z0-9_-]{1,40}$/.test(id)) out[date][id] = true;
  }
  return out;
}

export function cleanTz(input: unknown): string {
  if (typeof input !== "string" || input.length > 60) return "Asia/Dubai";
  try {
    new Intl.DateTimeFormat("en", { timeZone: input });
    return input;
  } catch {
    return "Asia/Dubai";
  }
}

/** Local date, weekday and minute of the day in a time zone. */
export function localNow(tz: string, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(at).map((p) => [p.type, p.value])
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function clock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Items whose notification time falls in the last `windowMin` minutes (the scheduler runs every 5). */
export function dueNotifications(events: AgendaEvent[], done: Record<string, Record<string, true>>, tz: string, windowMin = 6, at = new Date()) {
  const now = localNow(tz, at);
  const out: { event: AgendaEvent; date: string; title: string; body: string }[] = [];
  for (const [offset, date] of [[0, now.date], [1, addDays(now.date, 1)]] as const) {
    const weekday = (now.weekday + offset) % 7;
    for (const e of events) {
      if (!e.on || e.remind < 0) continue;
      if (e.date ? e.date !== date : !e.days.includes(weekday)) continue;
      const [h, m] = e.time.split(":").map(Number);
      const fireAt = offset * 1440 + h * 60 + m - e.remind;
      if (!(fireAt > now.minute - windowMin && fireAt <= now.minute)) continue;
      if (done[date]?.[e.id]) continue;
      out.push({ event: e, date, ...message(e) });
    }
  }
  return out;
}

function message(e: AgendaEvent): { title: string; body: string } {
  const when = e.remind > 0 ? `in ${e.remind >= 60 ? `${e.remind / 60} h` : `${e.remind} min`} (${clock(e.time)})` : "now";
  const length = e.minutes ? ` · ${e.type === "sleep" ? `${Math.round(e.minutes / 60)} h` : `${e.minutes} min`}` : "";
  const line: Record<AgendaType, string> = {
    workout: e.remind > 0 ? `Starts ${when}. Get your gear ready 🥊` : "Time to train. Open Sportlab and start your session 🥊",
    walk: `Your walk starts ${when}${length}. Fresh air, easy pace 🚶`,
    meal: `${e.title} ${when === "now" ? "time" : when}. Log it in Sportlab to stay on target.`,
    shake: "Recovery shake time: protein within the hour after training.",
    water: "Drink a glass of water and tap +250 ml.",
    stretch: `Stretch & mobility ${when}${length}. Your joints will thank you.`,
    sleep: e.remind > 0 ? `Lights out ${when}. Start winding down: screens off soon.` : "Lights out. Sleep is when you get stronger 😴",
    weigh: "Weigh-in: step on the scale before breakfast and log it in Progress.",
    pill: `${e.title} ${when === "now" ? "now" : when}.`,
    custom: `${e.title} ${when === "now" ? "now" : when}.`,
  };
  return { title: `${EMOJI[e.type]} ${e.title}`, body: line[e.type] };
}
