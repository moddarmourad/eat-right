import { isSameOriginRequest } from "@/lib/server/supabase";
import { isTrackedEvent, recordEvent } from "@/lib/server/tracking";

const recent = new Map<string, number[]>();

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return new Response(null, { status: 204 });

  // Basic flood protection: at most 60 events a minute per address on this server instance.
  const key = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const times = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= 60) return new Response(null, { status: 204 });
  times.push(now);
  recent.set(key, times);
  if (recent.size > 5000) recent.clear();

  try {
    const body = (await request.json()) as { event?: unknown; platform?: unknown };
    if (!isTrackedEvent(body.event)) return new Response(null, { status: 204 });
    await recordEvent(body.event, body.platform === "play" ? "play" : "web");
  } catch (error) {
    console.error("Could not record a usage event.", error);
  }
  return new Response(null, { status: 204 });
}
