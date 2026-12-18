import {
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseAdminRequest,
} from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };
const SPORTS = ["Weightlifting", "HIIT", "Muay Thai", "BJJ", "MMA", "Wrestling", "Boxing", "CrossFit", "Hyrox"];
const LEVELS = ["Beginner", "Intermediate", "Advanced"];
const DURATIONS = ["20 min", "30 min", "45 min", "60 min"];
const EQUIPMENT = ["Dumbbells", "Kettlebell", "Resistance bands", "Barbell", "Pull-up bar", "Jump rope", "Heavy bag"];

interface Plan {
  month: string; start: string; sport: string; level: string; duration: string; location: "Home" | "Gym";
  equipment: string[]; days: number[]; seed: number; done: Record<string, true>; createdAt: string; updatedAt: string;
}

/** Keep only known fields with valid values, so stored plans are always safe to render. */
function cleanPlan(input: unknown): Plan | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Record<string, unknown>;
  const month = typeof p.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.month) ? p.month : null;
  if (!month) return null;
  if (typeof p.sport !== "string" || !SPORTS.includes(p.sport)) return null;
  const days = Array.isArray(p.days)
    ? [...new Set(p.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
    : [];
  if (!days.length) return null;
  if (!Number.isInteger(p.seed) || (p.seed as number) < 0 || (p.seed as number) >= 2 ** 31) return null;
  const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && v.startsWith(month);
  const done: Record<string, true> = {};
  if (p.done && typeof p.done === "object" && !Array.isArray(p.done)) {
    for (const [key, value] of Object.entries(p.done)) if (value === true && isDay(key)) done[key] = true;
  }
  const iso = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date().toISOString());
  return {
    month,
    start: isDay(p.start) ? p.start : `${month}-01`,
    sport: p.sport,
    level: typeof p.level === "string" && LEVELS.includes(p.level) ? p.level : "Beginner",
    duration: typeof p.duration === "string" && DURATIONS.includes(p.duration) ? p.duration : "30 min",
    location: p.location === "Gym" ? "Gym" : "Home",
    equipment: Array.isArray(p.equipment) ? p.equipment.filter((e): e is string => typeof e === "string" && EQUIPMENT.includes(e)) : [],
    days,
    seed: p.seed as number,
    done,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

/** The signed-in member's saved monthly plan, or null. */
export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    const rows = await supabaseAdminRequest<{ plan: unknown }[]>(
      `sportlab_plans?select=plan&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
    );
    return Response.json({ plan: rows[0] ? cleanPlan(rows[0].plan) : null }, { headers: noStore });
  } catch (error) {
    console.error("Could not load the monthly plan.", error);
    return Response.json({ error: "Could not load your plan." }, { status: 503, headers: noStore });
  }
}

/** Save the member's plan, or remove it when plan is null. */
export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  const text = await request.text().catch(() => "");
  if (text.length > 12000) return Response.json({ error: "Plan is too large." }, { status: 413, headers: noStore });
  let body: { plan?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "Send a plan." }, { status: 400, headers: noStore });
  }
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    const id = encodeURIComponent(user.id);
    if (body.plan === null) {
      await supabaseAdminRequest<void>(`sportlab_plans?user_id=eq.${id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      return Response.json({ plan: null }, { headers: noStore });
    }
    const plan = cleanPlan(body.plan);
    if (!plan) return Response.json({ error: "That plan isn't valid." }, { status: 400, headers: noStore });
    await supabaseAdminRequest<void>("sportlab_plans?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: user.id, plan, updated_at: new Date().toISOString() }),
    });
    return Response.json({ plan }, { headers: noStore });
  } catch (error) {
    console.error("Could not save the monthly plan.", error);
    return Response.json({ error: "Could not save your plan." }, { status: 503, headers: noStore });
  }
}
