import { isAdmin } from "@/lib/server/admin";
import type { ReviewRow } from "@/lib/server/reviews";
import { isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every review with its status, newest first, plus the member's email so the admin knows who wrote it. */
export async function GET(request: Request) {
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  try {
    const rows = await supabaseAdminRequest<ReviewRow[]>("sportlab_reviews?select=*&order=updated_at.desc&limit=500");
    const ids = [...new Set(rows.map((r) => r.user_id))];
    const accounts = ids.length
      ? await supabaseAdminRequest<{ user_id: string; email: string }[]>(
          `sportlab_accounts?select=user_id,email&user_id=in.(${ids.map(encodeURIComponent).join(",")})`
        )
      : [];
    const emailById = new Map(accounts.map((a) => [a.user_id, a.email]));
    return Response.json({
      reviews: rows.map((r) => ({
        id: r.id, name: r.display_name, email: emailById.get(r.user_id) ?? "", sport: r.sport ?? "", rating: r.rating,
        text: r.body, lang: r.lang, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
      })),
    }, { headers: noStore });
  } catch (error) {
    console.error("Could not load reviews for the admin.", error);
    return Response.json({ error: "Could not load reviews." }, { status: 503, headers: noStore });
  }
}

/** Approve, hide or delete a review. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  let body: { id?: unknown; action?: unknown };
  try { body = await request.json(); } catch { body = {}; }
  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : "";
  const action = body.action;
  if (!id || !["approve", "hide", "delete"].includes(String(action))) {
    return Response.json({ error: "Unknown review or action." }, { status: 400, headers: noStore });
  }
  const path = `sportlab_reviews?id=eq.${id}`;
  try {
    if (action === "delete") {
      await supabaseAdminRequest<void>(path, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    } else {
      const approve = action === "approve";
      await supabaseAdminRequest<void>(path, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: approve ? "approved" : "hidden", approved_at: approve ? new Date().toISOString() : null }),
      });
    }
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("Could not update the review.", error);
    return Response.json({ error: "Could not update this review." }, { status: 503, headers: noStore });
  }
}
