import { authCallbackUrl, newPkce } from "@/lib/server/pkce";
import { getRequestOrigin, getSupabaseAuthConfig } from "@/lib/server/supabase";

/**
 * Starts a social sign-in: Supabase handles the provider, then sends the user back to
 * /api/auth/callback with a one-time code. PKCE ties that code to this browser.
 */
export function startOAuth(request: Request, provider: "google" | "apple"): Response {
  const origin = getRequestOrigin(request);
  let url: string;
  try {
    url = getSupabaseAuthConfig().url;
  } catch {
    return Response.redirect(`${origin}/?auth_error=${encodeURIComponent("Sign-in is not configured yet.")}`, 303);
  }
  const pkce = newPkce(origin);
  const params = new URLSearchParams({
    provider,
    redirect_to: authCallbackUrl(origin),
    code_challenge: pkce.challenge,
    code_challenge_method: "s256",
  });
  // Apple only shares the name on the very first sign-in, and only when asked for it.
  if (provider === "apple") params.set("scopes", "name email");
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${url}/auth/v1/authorize?${params}`,
      "Set-Cookie": pkce.cookie,
      "Cache-Control": "no-store",
    },
  });
}
