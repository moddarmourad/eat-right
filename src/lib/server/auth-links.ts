import { emailConfigured, sendAuthEmail } from "@/lib/server/email";
import { supabaseAuthAdminRequest } from "@/lib/server/supabase";

/**
 * Sportlab sends its own sign-up and reset emails (through Resend, from getsportlab.com) so people
 * never see the Supabase project address. Supabase only creates the one-time token here
 * (admin/generate_link sends no email); /api/auth/verify exchanges it for a session.
 */

export function ownAuthEmails(): boolean {
  return emailConfigured();
}

const recent = new Map<string, number[]>();
/** At most 3 emails per address per 15 minutes, so nobody can flood an inbox. */
export function tooManyAuthEmails(email: string): boolean {
  const now = Date.now();
  const list = (recent.get(email) ?? []).filter((t) => now - t < 15 * 60 * 1000);
  if (list.length >= 3) return true;
  list.push(now);
  if (recent.size > 5000) recent.clear();
  recent.set(email, list);
  return false;
}

export class AuthLinkError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function generateLink(body: Record<string, unknown>): Promise<string> {
  const response = await supabaseAuthAdminRequest("admin/generate_link", { method: "POST", body: JSON.stringify(body) });
  const result = (await response.json().catch(() => ({}))) as Record<string, unknown> & { properties?: Record<string, unknown> };
  if (!response.ok) {
    const message = typeof result.msg === "string" ? result.msg : typeof result.message === "string" ? result.message : "Could not create the link.";
    throw new AuthLinkError(message, response.status);
  }
  const hash = result.properties?.hashed_token ?? result.hashed_token;
  if (typeof hash !== "string" || !hash) throw new AuthLinkError("Supabase did not return a token.", 502);
  return hash;
}

function verifyUrl(origin: string, tokenHash: string, type: "signup" | "recovery"): string {
  return `${origin}/api/auth/verify?${new URLSearchParams({ token_hash: tokenHash, type })}`;
}

export async function sendSignupEmail(origin: string, input: { email: string; password: string; name: string }): Promise<void> {
  const hash = await generateLink({ type: "signup", email: input.email, password: input.password, data: { full_name: input.name } });
  await sendAuthEmail({ to: input.email, kind: "confirm", link: verifyUrl(origin, hash, "signup"), name: input.name });
}

/** Resolves quietly when the email has no account, so nobody can probe for accounts. */
export async function sendResetEmail(origin: string, email: string): Promise<void> {
  let hash: string;
  try {
    hash = await generateLink({ type: "recovery", email });
  } catch (error) {
    if (error instanceof AuthLinkError && error.status >= 400 && error.status < 500) return;
    throw error;
  }
  await sendAuthEmail({ to: email, kind: "reset", link: verifyUrl(origin, hash, "recovery") });
}
