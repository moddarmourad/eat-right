import { createHash, randomBytes } from "node:crypto";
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
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const params = new URLSearchParams({
    provider: "google",
    redirect_to: `${origin}/api/auth/callback`,
    code_challenge: challenge,
    code_challenge_method: "s256",
  });
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${url}/auth/v1/authorize?${params}`,
      "Set-Cookie": `sportlab_pkce=${verifier}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
      "Cache-Control": "no-store",
    },
  });
}
