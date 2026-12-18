import { authCallbackUrl, newPkce } from "@/lib/server/pkce";
import { getRequestOrigin, getSupabaseAuthConfig } from "@/lib/server/supabase";

// Starts "Sign in with Google": Supabase handles Google, then sends the user back to /api/auth/callback
// with a one-time code. PKCE ties that code to this browser, so it is useless to anyone else.
export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  let url: string;
  try {
    url = getSupabaseAuthConfig().url;
  } catch {
    return Response.redirect(`${origin}/index.html?auth_error=${encodeURIComponent("Sign-in is not configured yet.")}`, 303);
  }
  const pkce = newPkce(origin);
  const params = new URLSearchParams({
    provider: "google",
    redirect_to: authCallbackUrl(origin),
    code_challenge: pkce.challenge,
    code_challenge_method: "s256",
  });
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${url}/auth/v1/authorize?${params}`,
      "Set-Cookie": pkce.cookie,
      "Cache-Control": "no-store",
    },
  });
}
