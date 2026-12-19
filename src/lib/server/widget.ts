import { createHash, randomBytes } from "node:crypto";
import { cleanDone, cleanEvents, localNow, type AgendaEvent } from "@/lib/server/agenda";

/** Home-screen widget tokens: read-only access to one member's "today" list. Only the hash is stored. */
export function newWidgetToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashWidgetToken(token) };
}

export function hashWidgetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function bearerToken(request: Request) {
  const m = /^Bearer ([A-Za-z0-9_-]{40,64})$/.exec(request.headers.get("authorization") || "");
  return m ? m[1] : null;
}

export interface WidgetItem { id: string; title: string; time: string; type: string; done: boolean }

/** Today's items for the widget, in the member's own time zone. */
export function widgetDay(rawEvents: unknown, rawDone: unknown, tz: string, at = new Date()) {
  const now = localNow(tz, at);
  const done = cleanDone(rawDone)[now.date] || {};
  const items: WidgetItem[] = cleanEvents(rawEvents)
    .filter((e: AgendaEvent) => e.on && (e.date ? e.date === now.date : e.days.includes(now.weekday)))
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((e) => ({ id: e.id, title: e.title, time: e.time, type: e.type, done: !!done[e.id] }));
  const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const next = items.find((i) => !i.done && minuteOf(i.time) >= now.minute - 15) || null;
  return {
    date: now.date,
    next,
    upcoming: items.filter((i) => !i.done && i !== next && minuteOf(i.time) >= now.minute).slice(0, 3),
    done: items.filter((i) => i.done).length,
    total: items.length,
  };
}
