import {
  clearSessionCookies,
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseAdminRequest,
  supabaseAuthAdminRequest,
} from "@/lib/server/supabase";

/**
 * Deletes the signed-in member's Sportlab account (App Store and Google Play require this in the app).
 * All Sportlab data goes. The login itself is shared with webtheme.net, so it is deleted only when
 * nothing there uses it (sportlab_delete_account decides, in one transaction).
 */
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  const user = await getAuthenticatedUser(request).catch(() => null);
  if (!user) return Response.json({ error: "Sign in again to delete your account." }, { status: 401 });

  let confirm = "";
  try {
    confirm = String(((await request.json()) as { confirm?: unknown }).confirm ?? "");
  } catch {
    /* handled below */
  }
  if (confirm.trim().toUpperCase() !== "DELETE") {
    return Response.json({ error: "Type DELETE to confirm." }, { status: 400 });
  }

  let deleteLogin = false;
  try {
    deleteLogin = await supabaseAdminRequest<boolean>("rpc/sportlab_delete_account", {
      method: "POST",
      body: JSON.stringify({ p_user: user.id }),
    });
  } catch {
    return Response.json({ error: "Your account could not be deleted. Try again, or email hello@getsportlab.com." }, { status: 503 });
  }

  let loginDeleted = false;
  if (deleteLogin === true) {
    const response = await supabaseAuthAdminRequest(`admin/users/${encodeURIComponent(user.id)}`, { method: "DELETE" }).catch(() => null);
    loginDeleted = !!response && (response.ok || response.status === 404);
    if (!loginDeleted) console.error("Sportlab data deleted but the login could not be removed.", response?.status);
  }
  console.info("Sportlab account deleted.", { loginDeleted });
  return clearSessionCookies(Response.json({ ok: true, loginDeleted }, { headers: { "Cache-Control": "no-store" } }), request);
}
