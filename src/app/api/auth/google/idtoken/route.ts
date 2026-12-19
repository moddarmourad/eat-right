import { after } from "next/server";
import { sendWelcomeEmail } from "@/lib/server/email";
import { isSameOriginRequest, setSessionCookies, supabaseAuthRequest, type SupabaseSession } from "@/lib/server/supabase";
import { recordAccount } from "@/lib/server/tracking";

/** Finishes Google's own sign-in button: Supabase checks Google's signed ID token and returns a session. */
export async function POST(request: Request) {
  if (process.env.GOOGLE_GIS_ENABLED !== "1") return Response.json({ error: "Not available." }, { status: 404 });
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  let body: { credential?: unknown; nonce?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send the sign-in as JSON." }, { status: 400 });
  }
  const idToken = typeof body.credential === "string" ? body.credential : "";
  const nonce = typeof body.nonce === "string" ? body.nonce : "";
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken) || idToken.length > 4096 || !/^[A-Za-z0-9_-]{20,100}$/.test(nonce)) {
    return Response.json({ error: "Google sign-in did not complete. Try again." }, { status: 400 });
  }
  try {
    const response = await supabaseAuthRequest("token?grant_type=id_token", {
      method: "POST",
      body: JSON.stringify({ provider: "google", id_token: idToken, nonce }),
    });
    const session = (await response.json()) as SupabaseSession & { user?: { id?: string; email?: string; user_metadata?: Record<string, unknown> } };
    if (!response.ok || !session.access_token || !session.refresh_token) {
      return Response.json({ error: "Google sign-in failed. Try again." }, { status: 401 });
    }
    if (session.user) {
      const user = session.user;
      await recordAccount(user);
      const name = user.user_metadata?.full_name ?? user.user_metadata?.name;
      after(() => sendWelcomeEmail({ id: user.id, email: user.email, name: typeof name === "string" ? name : "" }));
    }
    return setSessionCookies(Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }), session, request);
  } catch (error) {
    console.error("Google ID-token sign-in failed.", error);
    return Response.json({ error: "Sign-in is unavailable right now. Try again shortly." }, { status: 503 });
  }
}
