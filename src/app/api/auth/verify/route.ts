import { after } from "next/server";
import { sendWelcomeEmail } from "@/lib/server/email";
import {
  getRequestOrigin,
  isSameOriginRequest,
  setSessionCookies,
  supabaseAuthRequest,
  type SupabaseSession,
} from "@/lib/server/supabase";
import { recordAccount } from "@/lib/server/tracking";

/**
 * Links in Sportlab's own sign-up and reset emails. GET shows a one-tap page (and submits it
 * automatically) because email scanners open links on their own: a plain GET must not use up
 * the one-time token. The POST swaps the token for a session and signs the user in.
 */

const TYPES = ["signup", "recovery"] as const;
type LinkType = (typeof TYPES)[number];

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash") ?? "";
  const type = url.searchParams.get("type") as LinkType;
  const ok = /^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) && TYPES.includes(type);
  const title = type === "recovery" ? "Set a new password" : "Confirm your account";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Sportlab</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#e2e8f0;font-family:-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:360px;padding:28px;text-align:center}b{display:block;color:#22d3ee;letter-spacing:.14em;font-size:13px;margin-bottom:14px}h1{font-size:22px;margin:0 0 10px;color:#fff}p{color:#94a3b8;font-size:14px}button{margin-top:16px;width:100%;border:0;border-radius:14px;background:#22d3ee;color:#020617;font-weight:700;font-size:16px;padding:14px}</style></head>
<body><main><b>SPORTLAB</b>${ok ? `<h1>${title}</h1><p>One moment…</p>
<form method="post" id="f"><input type="hidden" name="token_hash" value="${esc(tokenHash)}"><input type="hidden" name="type" value="${esc(type)}"><button type="submit">Continue</button></form>
<script>document.getElementById('f').submit()</script>` : `<h1>This link is not valid</h1><p>Open the latest email from Sportlab, or request a new one in the app.</p>`}</main></body></html>`;
  return new Response(html, {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

export async function POST(request: Request) {
  const origin = getRequestOrigin(request);
  const back = (query: string) =>
    new Response(null, { status: 303, headers: { Location: `${origin}/?${query}`, "Cache-Control": "no-store" } });
  if (!isSameOriginRequest(request)) return back(`auth_error=${encodeURIComponent("Open the link from your email again.")}`);

  const form = await request.formData().catch(() => null);
  const tokenHash = String(form?.get("token_hash") ?? "");
  const type = String(form?.get("type") ?? "") as LinkType;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) || !TYPES.includes(type)) {
    return back(`auth_error=${encodeURIComponent("This link is not valid. Request a new one.")}`);
  }

  try {
    const response = await supabaseAuthRequest("verify", {
      method: "POST",
      body: JSON.stringify({ type, token_hash: tokenHash }),
    });
    const session = (await response.json().catch(() => ({}))) as SupabaseSession & {
      user?: { id?: string; email?: string; user_metadata?: Record<string, unknown> };
    };
    if (!response.ok || !session.access_token || !session.refresh_token) {
      return back(`auth_error=${encodeURIComponent("This link has expired or was already used. Request a new one in the app.")}`);
    }
    const user = session.user ?? {};
    await recordAccount(user);
    if (type === "signup") {
      const name = user.user_metadata?.full_name;
      after(() => sendWelcomeEmail({ id: user.id, email: user.email, name: typeof name === "string" ? name : "" }));
    }
    return setSessionCookies(back(type === "recovery" ? "auth=reset" : "auth=confirmed"), session, request);
  } catch (error) {
    console.error("Email link sign-in failed.", error);
    return back(`auth_error=${encodeURIComponent("Sign-in is unavailable right now. Try again shortly.")}`);
  }
}
