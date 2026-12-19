import { after, connection } from "next/server";
import { getUserEntitlements } from "@/lib/server/purchases";
import { supabaseAdminRequest } from "@/lib/server/supabase";
import { bearerToken, hashWidgetToken, widgetDay } from "@/lib/server/widget";

const noStore = { "Cache-Control": "no-store" };

/** Read by the Android home-screen widget with its own token (no cookies). */
export async function GET(request: Request) {
  await connection();
  const token = bearerToken(request);
  if (!token) return Response.json({ error: "Link the widget from the Plan tab." }, { status: 401, headers: noStore });
  const hash = hashWidgetToken(token);
  const rows = await supabaseAdminRequest<{ user_id: string }[]>(
    `sportlab_widget_tokens?select=user_id&token_hash=eq.${hash}&limit=1`
  ).catch(() => null);
  if (rows === null) return Response.json({ error: "Try again in a moment." }, { status: 503, headers: noStore });
  if (!rows[0]) return Response.json({ error: "Link the widget from the Plan tab." }, { status: 401, headers: noStore });
  const userId = rows[0].user_id;

  after(() =>
    supabaseAdminRequest<void>(`sportlab_widget_tokens?token_hash=eq.${hash}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ last_used: new Date().toISOString() }),
    }).catch(() => undefined)
  );

  const owned = await getUserEntitlements(userId).catch(() => []);
  if (!owned.length) return Response.json({ locked: true }, { headers: noStore });

  const agenda = await supabaseAdminRequest<{ events: unknown; done: unknown; tz: string }[]>(
    `sportlab_agendas?select=events,done,tz&user_id=eq.${encodeURIComponent(userId)}&limit=1`
  ).catch(() => []);
  if (!agenda[0]) return Response.json({ empty: true }, { headers: noStore });
  return Response.json(widgetDay(agenda[0].events, agenda[0].done, agenda[0].tz || "Asia/Dubai"), { headers: noStore });
}
