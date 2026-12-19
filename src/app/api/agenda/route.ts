import { connection } from "next/server";
import { cleanDone, cleanEvents, cleanTz } from "@/lib/server/agenda";
import { getUserEntitlements } from "@/lib/server/purchases";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  await connection();
  const user = await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in to see your plan." }, { status: 401, headers: noStore });
  const rows = await supabaseAdminRequest<{ events: unknown; tz: string }[]>(
    `sportlab_agendas?select=events,tz&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
  ).catch(() => []);
  return Response.json({ agenda: rows[0] ? { events: cleanEvents(rows[0].events), tz: rows[0].tz } : null }, { headers: noStore });
}

/** Saves the member's plan so reminders can be sent while the app is closed. */
export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  const user = await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in to save your plan." }, { status: 401 });
  const owned = await getUserEntitlements(user.id).catch(() => []);
  if (!owned.length) return Response.json({ error: "The planner is part of a Sportlab membership." }, { status: 403 });

  let body: { events?: unknown; done?: unknown; tz?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send the plan as JSON." }, { status: 400 });
  }
  const row = { user_id: user.id, events: cleanEvents(body.events), done: cleanDone(body.done), tz: cleanTz(body.tz), updated_at: new Date().toISOString() };
  try {
    await supabaseAdminRequest<void>("sportlab_agendas?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(row),
    });
  } catch {
    return Response.json({ error: "Your plan could not be saved. Try again." }, { status: 503 });
  }
  return Response.json({ ok: true, events: row.events.length });
}
