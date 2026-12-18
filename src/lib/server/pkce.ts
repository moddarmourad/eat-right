import { createHash, randomBytes } from "node:crypto";

export const PKCE_COOKIE = "sportlab_pkce";

/** A PKCE pair: the challenge goes to Supabase, the verifier stays in an HttpOnly cookie in this browser. */
export function newPkce(origin: string) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return {
    challenge,
    cookie: `${PKCE_COOKIE}=${verifier}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=3600${secure}`,
  };
}

/**
 * Supabase only sends sign-in links back to addresses on its allow list. The app also runs on
 * getsportlab.com, so links for it go through the already trusted address first and are handed
 * straight back by /api/auth/callback. The one-time code is useless without the PKCE cookie that
 * only the starting browser holds on its own domain, so passing it along is safe.
 */
const TRUSTED_AUTH_ORIGIN = "https://eat-right.vercel.app";
export const AUTH_RELAY_HOSTS = ["getsportlab.com", "www.getsportlab.com"];

export function authCallbackUrl(origin: string, next?: string): string {
  const host = new URL(origin).host;
  const params = new URLSearchParams();
  if (next) params.set("next", next);
  if (AUTH_RELAY_HOSTS.includes(host)) {
    params.set("relay", host);
    return `${TRUSTED_AUTH_ORIGIN}/api/auth/callback?${params}`;
  }
  const query = params.toString();
  return `${origin}/api/auth/callback${query ? `?${query}` : ""}`;
}
