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
