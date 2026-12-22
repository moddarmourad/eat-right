import { cleanText, detectLang, publicReview, REVIEW_SPORTS, shortName, type ReviewRow } from "@/lib/server/reviews";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };

/**
 * GET: approved reviews for the website (public, cached briefly).
 * GET ?mine=1: the signed-in member's own review, whatever its status.
 */
export async function GET(request: Request) {
  const mine = new URL(request.url).searchParams.get("mine") === "1";
  try {
    if (mine) {
      const user = await getAuthenticatedUser(request);
      if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
      const rows = await supabaseAdminRequest<ReviewRow[]>(
        `sportlab_reviews?select=*&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
      );
      const r = rows[0];
      return Response.json({ review: r ? { ...publicReview(r), status: r.status } : null }, { headers: noStore });
    }
    const rows = await supabaseAdminRequest<ReviewRow[]>(
      "sportlab_reviews?select=*&status=eq.approved&order=approved_at.desc&limit=60"
    );
    const reviews = rows.map(publicReview);
    const average = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;
    return Response.json(
      { reviews, count: reviews.length, average: Math.round(average * 10) / 10 },
      {
        // Browsers always ask again; Vercel's edge keeps a copy for 30 seconds so approvals show quickly.
        headers: { "Cache-Control": "no-cache", "CDN-Cache-Control": "public, s-maxage=30, stale-while-revalidate=30" },
      }
    );
  } catch (error) {
    console.error("Could not load reviews.", error);
    return Response.json({ reviews: [], count: 0, average: 0 }, { status: 503, headers: noStore });
  }
}

/** Save or update the signed-in member's review. Any change sends it back for approval. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  let body: { rating?: unknown; text?: unknown; name?: unknown; sport?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a rating and a review." }, { status: 400, headers: noStore });
  }
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return Response.json({ error: "Pick 1 to 5 stars." }, { status: 400, headers: noStore });
  }
  const text = cleanText(body.text, 600);
  if (text.length < 10) {
    return Response.json({ error: "Write at least a sentence (10 characters or more)." }, { status: 400, headers: noStore });
  }
  if (/https?:\/\/|www\.|<[a-z]/i.test(text)) {
    return Response.json({ error: "Links are not allowed in reviews." }, { status: 400, headers: noStore });
  }
  const sport = typeof body.sport === "string" && REVIEW_SPORTS.includes(body.sport) ? body.sport : null;
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    let name = shortName(cleanText(body.name, 60));
    if (!name) {
      const rows = await supabaseAdminRequest<{ full_name: string | null }[]>(
        `sportlab_accounts?select=full_name&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
      );
      name = shortName(rows[0]?.full_name ?? "") || "Sportlab member";
    }
    const now = new Date().toISOString();
    await supabaseAdminRequest<void>("sportlab_reviews?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: user.id, display_name: name, sport, rating, body: text, lang: detectLang(text),
        status: "pending", approved_at: null, updated_at: now,
      }),
    });
    return Response.json({ ok: true, status: "pending" }, { headers: noStore });
  } catch (error) {
    console.error("Could not save the review.", error);
    return Response.json({ error: "Could not save your review. Try again shortly." }, { status: 503, headers: noStore });
  }
}

/** Delete the signed-in member's own review. */
export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    await supabaseAdminRequest<void>(`sportlab_reviews?user_id=eq.${encodeURIComponent(user.id)}`, {
      method: "DELETE", headers: { Prefer: "return=minimal" },
    });
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("Could not delete the review.", error);
    return Response.json({ error: "Could not delete your review." }, { status: 503, headers: noStore });
  }
}
