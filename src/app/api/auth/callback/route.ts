import {
  getRequestOrigin,
  setSessionCookies,
  supabaseAuthRequest,
  type SupabaseSession,
} from "@/lib/server/supabase";
import { recordAccount } from "@/lib/server/tracking";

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
  const clearPkce = `sportlab_pkce=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
  const back = (query: string) =>
    new Response(null, {
      status: 303,
      headers: { Location: `${origin}/index.html?${query}`, "Set-Cookie": clearPkce, "Cache-Control": "no-store" },
    });

  const providerError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (providerError) return back(`auth_error=${encodeURIComponent(providerError.slice(0, 200))}`);

  const code = url.searchParams.get("code");
  const verifier = readCookie(request, "sportlab_pkce");
  if (!code || !verifier) return back(`auth_error=${encodeURIComponent("Sign-in expired. Please try again.")}`);

  try {
    const response = await supabaseAuthRequest("token?grant_type=pkce", {
      method: "POST",
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });
    const session = (await response.json()) as SupabaseSession & { user?: { id?: string; email?: string } };
    if (!response.ok || !session.access_token || !session.refresh_token) {
      return back(`auth_error=${encodeURIComponent("Google sign-in failed. Please try again.")}`);
    }
    if (session.user) await recordAccount(session.user);
    const done = back("auth=google");
    return setSessionCookies(done, session, request);
  } catch (error) {
    console.error("Google sign-in could not be completed.", error);
    return back(`auth_error=${encodeURIComponent("Google sign-in is unavailable right now.")}`);
  }
}
