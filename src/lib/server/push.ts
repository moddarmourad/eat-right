import webpush from "web-push";
import { supabaseAdminRequest } from "@/lib/server/supabase";

/** Web push (VAPID). Subscriptions live in sportlab_push_subs; dead ones are removed when a send fails with 404/410. */

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

let configured = false;
function configure(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails("mailto:hello@getsportlab.com", pub, priv);
  configured = true;
  return true;
}

interface SubRow { endpoint: string; user_id: string; p256dh: string; auth: string }
export interface PushMessage { title: string; body: string; tag?: string; url?: string }

export async function saveSubscription(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, tz: string) {
  await supabaseAdminRequest<void>("sportlab_push_subs?on_conflict=endpoint", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ endpoint: sub.endpoint, user_id: userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, tz }),
  });
}

export async function subscriptionsFor(userIds: string[]): Promise<SubRow[]> {
  if (!userIds.length) return [];
  return supabaseAdminRequest<SubRow[]>(
    `sportlab_push_subs?select=endpoint,user_id,p256dh,auth&user_id=in.(${userIds.map(encodeURIComponent).join(",")})`
  );
}

export async function allSubscribedUsers(): Promise<string[]> {
  const rows = await supabaseAdminRequest<{ user_id: string }[]>("sportlab_push_subs?select=user_id");
  return [...new Set(rows.map((r) => r.user_id))];
}

/** Sends to every device of the user. Returns how many devices got it. */
export async function sendToSubs(subs: SubRow[], message: PushMessage): Promise<number> {
  if (!configure() || !subs.length) return 0;
  const payload = JSON.stringify({ ...message, url: message.url || "/?tab=plan" });
  let ok = 0;
  await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 900, urgency: "high" });
      ok += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await supabaseAdminRequest<void>(`sportlab_push_subs?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, { method: "DELETE" }).catch(() => {});
      } else {
        console.error("Push send failed.", status ?? error);
      }
    }
  }));
  return ok;
}
