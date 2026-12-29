import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { cleanDone, cleanEvents, cleanTz, dueNotifications } from "@/lib/server/agenda";
import { sendSessionReminders } from "@/lib/server/community";
import { allSubscribedUsers, sendToSubs, subscriptionsFor } from "@/lib/server/push";
import { supabaseAdminRequest } from "@/lib/server/supabase";

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

interface AgendaRow { user_id: string; events: unknown; done: unknown; tz: string }

/** Called every 5 minutes by Supabase pg_cron. Sends the reminders that are due now. */
async function run(request: Request) {
  await connection();
  if (!authorised(request)) return Response.json({ error: "Not allowed." }, { status: 401 });

  // Group training sessions starting in about an hour.
  const sessionReminders = await sendSessionReminders(new Date()).catch((error) => { console.error("Session reminders failed.", error); return 0; });

  const users = await allSubscribedUsers();
  if (!users.length) return Response.json({ users: 0, sent: 0, sessionReminders });
  const agendas = await supabaseAdminRequest<AgendaRow[]>(
    `sportlab_agendas?select=user_id,events,done,tz&user_id=in.(${users.map(encodeURIComponent).join(",")})`
  );

  const now = new Date();
  let sent = 0;
  for (const agenda of agendas) {
    const due = dueNotifications(cleanEvents(agenda.events), cleanDone(agenda.done), cleanTz(agenda.tz), 6, now);
    if (!due.length) continue;
    const subs = await subscriptionsFor([agenda.user_id]);
    for (const item of due) {
      // Claim the reminder first so an overlapping run never sends it twice.
      const key = `push:${agenda.user_id}:${item.event.id}:${item.date}`;
      const claimed = await supabaseAdminRequest<{ key: string }[]>("sportlab_push_log?on_conflict=key", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
        body: JSON.stringify({ key }),
      }).catch(() => []);
      if (!claimed.length) continue;
      sent += await sendToSubs(subs, { title: item.title, body: item.body, tag: `sl-${item.event.id}`, url: "/?tab=plan" });
    }
  }

  // Keep the log small: three days is plenty to stop repeats.
  if (now.getUTCMinutes() < 5) {
    await supabaseAdminRequest<void>(`sportlab_push_log?sent_at=lt.${new Date(now.getTime() - 3 * 86400000).toISOString()}`, { method: "DELETE" }).catch(() => {});
  }
  return Response.json({ users: agendas.length, sent, sessionReminders });
}

export const GET = run;
export const POST = run;
