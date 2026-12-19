import {
  getRequestOrigin,
  setSessionCookies,
  supabaseAuthRequest,
  type SupabaseSession,
} from "@/lib/server/supabase";
import { recordAccount } from "@/lib/server/tracking";
import { sendWelcomeEmail } from "@/lib/server/email";
import { after } from "next/server";
import { AUTH_RELAY_HOSTS, PKCE_COOKIE } from "@/lib/server/pkce";

function readCookie(request: Request, name: string): string | null {
  const match = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

// Finishes "Sign in with Google": swaps the one-time code for a session and stores it in the
// same HttpOnly cookies as email sign-in, then returns to the app.
export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const url = new URL(request.url);
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  const clearPkce = `${PKCE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  const back = (query: string) =>
    new Response(null, {
      status: 303,
      headers: { Location: `${origin}/?${query}`, "Set-Cookie": clearPkce, "Cache-Control": "no-store" },
    });

  // Links for getsportlab.com arrive here first; send them on unchanged to finish there,
  // where this browser's PKCE cookie lives. Only our own hosts are accepted.
  const relay = url.searchParams.get("relay");
  if (relay && AUTH_RELAY_HOSTS.includes(relay) && new URL(origin).host !== relay) {
    const onward = new URLSearchParams(url.searchParams);
    onward.delete("relay");
    return new Response(null, {
      status: 303,
      headers: { Location: `https://${relay}/api/auth/callback?${onward}`, "Cache-Control": "no-store" },
    });
  }

  const providerError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (providerError) return back(`auth_error=${encodeURIComponent(providerError.slice(0, 200))}`);

  const code = url.searchParams.get("code");
  const verifier = readCookie(request, PKCE_COOKIE);
  if (!code || !verifier) {
    return back(`auth_error=${encodeURIComponent("This link expired or was opened on a different device or browser. Request a new one and open it on this device.")}`);
  }

  try {
    const response = await supabaseAuthRequest("token?grant_type=pkce", {
      method: "POST",
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });
    const session = (await response.json()) as SupabaseSession & { user?: { id?: string; email?: string } };
    if (!response.ok || !session.access_token || !session.refresh_token) {
      return back(`auth_error=${encodeURIComponent("Sign-in failed. The link may have expired; please try again.")}`);
    }
    if (session.user) {
      const user = session.user as { id?: string; email?: string; user_metadata?: Record<string, unknown> };
      await recordAccount(user);
      const name = user.user_metadata?.full_name ?? user.user_metadata?.name;
      after(() => sendWelcomeEmail({ id: user.id, email: user.email, name: typeof name === "string" ? name : "" }));
    }
    const next = url.searchParams.get("next");
    const done = back(next === "reset" ? "auth=reset" : next === "confirm" ? "auth=confirmed" : "auth=google");
    return setSessionCookies(done, session, request);
  } catch (error) {
    console.error("Google sign-in could not be completed.", error);
    return back(`auth_error=${encodeURIComponent("Sign-in is unavailable right now. Try again shortly.")}`);
  }
}
