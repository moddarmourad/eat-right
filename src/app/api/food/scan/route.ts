import { timingSafeEqual } from "node:crypto";
import { scanMeal } from "@/lib/server/meal-scan";
import { getUserEntitlements } from "@/lib/server/purchases";
import { getAuthenticatedUser, isSameOriginRequest } from "@/lib/server/supabase";
import { isOwner } from "@/lib/server/owner";

const MAX_IMAGE_CHARS = 2_500_000; // about 1.8 MB of JPEG; the app sends about 200 KB
const DAILY_LIMIT = 30;
const used = new Map<string, { day: string; count: number }>();

function overLimit(userId: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const entry = used.get(userId);
  if (!entry || entry.day !== day) {
    if (used.size > 5000) used.clear();
    used.set(userId, { day, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > DAILY_LIMIT;
}

/** Server-side health test with the cron secret (the same one Vercel's scheduler uses). */
function isOperator(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  const operator = isOperator(request);
  if (!operator && !isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const user = operator ? { id: "operator" } : await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in to use Meal scan." }, { status: 401 });
  if (!operator) {
    const owned = await getUserEntitlements(user.id).catch(() => null);
    if (owned === null) return Response.json({ error: "Could not check your membership. Try again." }, { status: 503 });
    if (!owned.length) return Response.json({ error: "Scan my plate is part of a Sportlab membership.", membersOnly: true }, { status: 403 });
  }

  let image = "";
  try {
    const body = (await request.json()) as { image?: unknown };
    image = typeof body.image === "string" ? body.image : "";
  } catch {
    return Response.json({ error: "Send the photo as JSON." }, { status: 400 });
  }
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE_CHARS) {
    return Response.json({ error: "That photo could not be read. Try another one." }, { status: 400 });
  }
  if (!isOwner(user as { email?: string }) && overLimit(user.id)) {
    return Response.json({ error: `You have used today's ${DAILY_LIMIT} meal scans. Search or Quick add still work.` }, { status: 429 });
  }

  try {
    const result = await scanMeal(image);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Meal scan failed.", error);
    const detail = operator && error instanceof Error ? { detail: error.message } : {};
    return Response.json({ error: "Meal scan is unavailable right now. Try again in a moment.", ...detail }, { status: 503 });
  }
}

/** Whether Meal scan is switched on, so the app only shows the button when it works. */
export async function GET() {
  const enabled = !!(process.env.GEMINI_API_KEY || process.env.AI_GATEWAY_API_KEY_VERIFIED);
  return Response.json({ enabled }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
}
