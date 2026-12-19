import { getUserEntitlements } from "@/lib/server/purchases";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";
import { newWidgetToken } from "@/lib/server/widget";

const noStore = { "Cache-Control": "no-store" };

/** Creates a widget token for the signed-in member. The app hands it to the Android widget. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  const user = await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  const owned = await getUserEntitlements(user.id).catch(() => []);
  if (!owned.length) return Response.json({ error: "The widget is part of a Sportlab membership." }, { status: 403 });

  const { token, hash } = newWidgetToken();
  try {
    // One phone at a time is plenty: older widget links stop working.
    await supabaseAdminRequest<void>(`sportlab_widget_tokens?user_id=eq.${encodeURIComponent(user.id)}`, {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    });
    await supabaseAdminRequest<void>("sportlab_widget_tokens", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ token_hash: hash, user_id: user.id }),
    });
  } catch {
    return Response.json({ error: "The widget could not be linked. Try again." }, { status: 503 });
  }
  return Response.json({ token }, { headers: noStore });
}

/** Unlinks every widget for this member. */
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  const user = await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in first." }, { status: 401 });
  await supabaseAdminRequest<void>(`sportlab_widget_tokens?user_id=eq.${encodeURIComponent(user.id)}`, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  }).catch(() => undefined);
  return Response.json({ ok: true });
}
