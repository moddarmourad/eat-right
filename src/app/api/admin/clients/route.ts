import { isAdmin } from "@/lib/server/admin";
import { isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Remove a client's Sportlab data: account record (name, phone), memberships, monthly plan, friends,
 * leaderboard scores and friend profile. Their login is shared with other apps and is not
 * touched, so they can sign in again later as a new member. Payment records are kept for
 * accounting.
 */
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  if (!isAdmin(request)) {
    return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  }
  const userId = new URL(request.url).searchParams.get("userId") ?? "";
  if (!UUID.test(userId)) {
    return Response.json({ error: "Unknown client." }, { status: 400, headers: noStore });
  }
  const id = encodeURIComponent(userId);
  const del = (path: string) =>
    supabaseAdminRequest<void>(path, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  try {
    await Promise.all([
      del(`sportlab_discipline_entitlements?user_id=eq.${id}`),
      del(`sportlab_friends?or=(user_id.eq.${id},friend_id.eq.${id})`),
      del(`sportlab_daily_scores?user_id=eq.${id}`),
      del(`sportlab_profiles?user_id=eq.${id}`),
      del(`sportlab_plans?user_id=eq.${id}`),
      del(`sportlab_reviews?user_id=eq.${id}`),
    ]);
    await del(`sportlab_accounts?user_id=eq.${id}`);
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("Could not remove the client.", error);
    return Response.json({ error: "Could not remove this client. Try again." }, { status: 503, headers: noStore });
  }
}
