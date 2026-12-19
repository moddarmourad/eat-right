import { connection } from "next/server";
import { cleanTz } from "@/lib/server/agenda";
import { pushPublicKey, saveSubscription, sendToSubs, subscriptionsFor } from "@/lib/server/push";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

/** The VAPID public key the browser subscribes with. */
export async function GET() {
  await connection();
  const publicKey = pushPublicKey();
  return Response.json({ enabled: !!publicKey, publicKey }, { headers: { "Cache-Control": "no-store" } });
}

async function signedIn(request: Request) {
  if (!isSameOriginRequest(request)) return null;
  return getAuthenticatedUser(request).catch(() => null);
}

/** Saves this device's push subscription. */
export async function POST(request: Request) {
  const user = await signedIn(request);
  if (!user) return Response.json({ error: "Sign in to turn on reminders." }, { status: 401 });
  let body: { subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; tz?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send the subscription as JSON." }, { status: 400 });
  }
  const sub = body.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth : "";
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || p256dh.length > 200 || !auth || auth.length > 100) {
    return Response.json({ error: "That subscription is not valid." }, { status: 400 });
  }
  try {
    await saveSubscription(user.id, { endpoint, keys: { p256dh, auth } }, cleanTz(body.tz));
  } catch {
    return Response.json({ error: "Reminders could not be turned on. Try again." }, { status: 503 });
  }
  return Response.json({ ok: true });
}

/** Sends a test notification to every device of the signed-in user. */
export async function PATCH(request: Request) {
  const user = await signedIn(request);
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const subs = await subscriptionsFor([user.id]).catch(() => []);
  if (!subs.length) return Response.json({ error: "Turn on notifications on this device first." }, { status: 404 });
  const sent = await sendToSubs(subs, { title: "🔔 Sportlab reminders are on", body: "You'll get a nudge before every walk, meal and workout in your plan.", tag: "sportlab-test" });
  return Response.json({ ok: sent > 0, sent });
}

/** Removes one device's subscription. */
export async function DELETE(request: Request) {
  const user = await signedIn(request);
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const endpoint = new URL(request.url).searchParams.get("endpoint") ?? "";
  if (!endpoint) return Response.json({ error: "Missing endpoint." }, { status: 400 });
  await supabaseAdminRequest<void>(
    `sportlab_push_subs?endpoint=eq.${encodeURIComponent(endpoint)}&user_id=eq.${encodeURIComponent(user.id)}`,
    { method: "DELETE" }
  ).catch(() => {});
  return Response.json({ ok: true });
}
