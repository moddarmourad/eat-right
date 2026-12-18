import { normaliseName, normalisePhone } from "@/lib/server/contact";
import {
  getAuthenticatedUser,
  isSameOriginRequest,
  supabaseAdminRequest,
} from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };

interface ContactRow { full_name: string | null; phone: string | null }

/** The signed-in member's name and phone, so the app knows whether to ask for them. */
export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    const rows = await supabaseAdminRequest<ContactRow[]>(
      `sportlab_accounts?select=full_name,phone&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
    );
    const row = rows[0];
    return Response.json({ name: row?.full_name ?? "", phone: row?.phone ?? "" }, { headers: noStore });
  } catch (error) {
    console.error("Could not load the member's contact details.", error);
    return Response.json({ error: "Could not load your details. Try again shortly." }, { status: 503, headers: noStore });
  }
}

/** Save the signed-in member's name and phone. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  }
  let body: { name?: unknown; phone?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send your name and phone number." }, { status: 400, headers: noStore });
  }
  const name = normaliseName(body.name);
  if (!name) return Response.json({ error: "Enter your full name." }, { status: 400, headers: noStore });
  const phone = normalisePhone(body.phone);
  if (!phone) {
    return Response.json(
      { error: "Enter a valid phone number, for example 050 123 4567 or +971 50 123 4567." },
      { status: 400, headers: noStore }
    );
  }
  try {
    const user = await getAuthenticatedUser(request);
    if (!user || !user.email) return Response.json({ error: "Sign in first." }, { status: 401, headers: noStore });
    await supabaseAdminRequest<void>("sportlab_accounts?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: user.id,
        email: user.email,
        full_name: name,
        phone,
        contact_updated_at: new Date().toISOString(),
        last_seen_at: new Date().toISOString(),
      }),
    });
    return Response.json({ name, phone }, { headers: noStore });
  } catch (error) {
    console.error("Could not save the member's contact details.", error);
    return Response.json({ error: "Could not save your details. Try again shortly." }, { status: 503, headers: noStore });
  }
}
