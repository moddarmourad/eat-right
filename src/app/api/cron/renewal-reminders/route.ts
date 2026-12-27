import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { emailConfigured, sendRenewalReminderEmail, sendSixMonthOfferEmail, sendTestEmail } from "@/lib/server/email";
import { supabaseAdminRequest } from "@/lib/server/supabase";

/** Days before the end of a membership that the reminder goes out. */
const REMIND_DAYS = 7;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Runs once a day (vercel.json). Emails members whose membership ends within REMIND_DAYS. */
export async function GET(request: Request) {
  await connection();
  if (!authorised(request)) return Response.json({ error: "Not allowed." }, { status: 401 });
  if (!emailConfigured()) return Response.json({ sent: 0, skipped: "email not configured" });

  // ?test=1 sends one test email to the first account (the owner) and reports the result.
  if (new URL(request.url).searchParams.get("test") === "1") {
    const owner = await supabaseAdminRequest<{ email: string }[]>("sportlab_accounts?select=email&order=created_at.asc&limit=1");
    if (!owner[0]?.email) return Response.json({ ok: false, error: "No account found." });
    return Response.json(await sendTestEmail(owner[0].email));
  }

  const now = new Date();
  const offerSent = await sendOfferOnce(now).catch((error) => { console.error("Offer emails failed.", error); return 0; });
  const until = new Date(now.getTime() + REMIND_DAYS * 86400000);
  const query = new URLSearchParams({ select: "user_id,discipline,expires_at" });
  query.append("expires_at", `gt.${now.toISOString()}`);
  query.append("expires_at", `lte.${until.toISOString()}`);

  try {
    const due = await supabaseAdminRequest<{ user_id: string; discipline: string; expires_at: string }[]>(
      `sportlab_discipline_entitlements?${query}`
    );
    if (!due.length) return Response.json({ sent: 0, offerSent });

    const ids = [...new Set(due.map((row) => row.user_id))];
    const accounts = await supabaseAdminRequest<{ user_id: string; email: string; full_name: string | null }[]>(
      `sportlab_accounts?select=user_id,email,full_name&user_id=in.(${ids.join(",")})`
    );
    const byId = new Map(accounts.map((a) => [a.user_id, a]));

    // Sports that end at the same moment came from one payment (the first month unlocks them all): one email each.
    const groups = new Map<string, typeof due>();
    for (const row of due) {
      const key = `${row.user_id}|${row.expires_at}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    let sent = 0;
    for (const rows of groups.values()) {
      const row = rows[0];
      const account = byId.get(row.user_id);
      if (!account?.email) continue;
      const ok = await sendRenewalReminderEmail({
        userId: row.user_id,
        email: account.email,
        name: account.full_name,
        discipline: row.discipline,
        expiresAt: row.expires_at,
        allAccess: rows.length > 1,
      });
      if (ok) sent += 1;
    }
    return Response.json({ sent, due: due.length, offerSent });
  } catch (error) {
    console.error("Renewal reminders failed.", error);
    return Response.json({ error: "Renewal reminders failed." }, { status: 500 });
  }
}

/** The AED 50 / 6 months launch: one email to people who signed up before the launch and are not members.
 *  The owner's account (the first one) and test addresses are skipped. Each person gets it at most once
 *  (sendOnce key), and the step stops by itself after OFFER_UNTIL. */
const OFFER_SIGNED_UP_BEFORE = "2026-12-28T00:00:00Z";
const OFFER_UNTIL = "2027-01-10T00:00:00Z";
async function sendOfferOnce(now: Date): Promise<number> {
  if (now >= new Date(OFFER_UNTIL)) return 0;
  const accounts = await supabaseAdminRequest<{ user_id: string; email: string; full_name: string | null }[]>(
    `sportlab_accounts?select=user_id,email,full_name&created_at=lt.${OFFER_SIGNED_UP_BEFORE}&order=created_at.asc`
  );
  const members = await supabaseAdminRequest<{ user_id: string }[]>(
    `sportlab_discipline_entitlements?select=user_id&expires_at=gt.${now.toISOString()}`
  );
  const memberIds = new Set(members.map((m) => m.user_id));
  let sent = 0;
  for (const account of accounts.slice(1)) {
    const email = (account.email || "").toLowerCase();
    if (!email || memberIds.has(account.user_id) || /@(example\.(com|org|net)|test\.com)$/.test(email)) continue;
    if (await sendSixMonthOfferEmail({ userId: account.user_id, email: account.email, name: account.full_name })) sent += 1;
  }
  return sent;
}
