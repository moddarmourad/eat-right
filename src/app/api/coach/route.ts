import { timingSafeEqual } from "node:crypto";
import { askCoach, COACH_DAILY_LIMIT, type ChatMessage } from "@/lib/server/coach";
import { isOwner } from "@/lib/server/owner";
import { getUserEntitlements } from "@/lib/server/purchases";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const FREE_SPORTS = ["Weightlifting", "HIIT"];
const MAX_CONTEXT = 16000;

/** Server-side health test with the cron secret. */
function isOperator(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function cleanMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-12).flatMap((m): ChatMessage[] => {
    const item = (m ?? {}) as Record<string, unknown>;
    const role = item.role === "user" ? "user" : item.role === "coach" ? "coach" : null;
    const text = typeof item.text === "string" ? item.text.trim().slice(0, 1000) : "";
    return role && text ? [{ role, text }] : [];
  });
}

/** The member's own date (they may be a day ahead of or behind UTC). */
function memberToday(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const diff = Math.abs(new Date(`${value}T12:00:00Z`).getTime() - Date.now());
  return diff < 40 * 3600 * 1000 ? value : null;
}

export async function POST(request: Request) {
  const operator = isOperator(request);
  if (!operator && !isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  const user = operator ? { id: "operator" } : await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in to talk to your coach." }, { status: 401 });

  const owned = operator ? ["Muay Thai", "BJJ", "MMA", "Wrestling", "Boxing", "CrossFit", "Hyrox"] : await getUserEntitlements(user.id).catch(() => null);
  if (owned === null) return Response.json({ error: "Could not check your membership. Try again." }, { status: 503 });
  if (!owned.length) return Response.json({ error: "Coach is part of a Sportlab membership.", membersOnly: true }, { status: 403 });

  let body: { messages?: unknown; context?: unknown; today?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send the chat as JSON." }, { status: 400 });
  }
  const messages = cleanMessages(body.messages);
  const today = memberToday(body.today);
  if (!messages.length || messages[messages.length - 1].role !== "user" || !today) {
    return Response.json({ error: "Type a message first." }, { status: 400 });
  }
  const context = body.context && typeof body.context === "object" ? body.context : {};
  const contextText = JSON.stringify(context);
  if (contextText.length > MAX_CONTEXT) return Response.json({ error: "Too much data to send. Try again." }, { status: 413 });
  const plan = (context as { plan?: { events?: unknown } }).plan;
  const events = new Map<string, string>();
  for (const e of Array.isArray(plan?.events) ? plan.events : []) {
    const item = (e ?? {}) as { id?: unknown; time?: unknown };
    if (typeof item.id === "string") events.set(item.id, typeof item.time === "string" ? item.time : "");
  }

  let left = COACH_DAILY_LIMIT;
  if (!operator && !isOwner(user as { email?: string })) {
    const used = await supabaseAdminRequest<number>("rpc/sportlab_coach_hit", {
      method: "POST",
      body: JSON.stringify({ p_user: user.id, p_limit: COACH_DAILY_LIMIT }),
    }).catch(() => 0);
    if (used === -1) {
      return Response.json({ error: `You've used today's ${COACH_DAILY_LIMIT} coach messages. Your coach is back tomorrow 💪`, limit: true }, { status: 429 });
    }
    left = Math.max(0, COACH_DAILY_LIMIT - (used || 0));
  }

  try {
    const { raw, ...answer } = await askCoach({ messages, context: contextText, today, events, sports: new Set([...FREE_SPORTS, ...owned]) });
    return Response.json({ ...answer, left, ...(operator ? { raw } : {}) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Coach failed.", error);
    const detail = operator && error instanceof Error ? { detail: error.message } : {};
    return Response.json({ error: "Your coach is busy right now. Try again in a moment.", ...detail }, { status: 503 });
  }
}
