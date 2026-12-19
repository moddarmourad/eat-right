import {
  clearSessionCookies,
  getSupabaseAuthConfig,
  getSupabaseUser,
  isSameOriginRequest,
  publicUser,
  readSessionTokens,
  setSessionCookies,
  supabaseAuthRequest,
  type SupabaseSession,
  type SupabaseUser,
} from "@/lib/server/supabase";
import { recordAccount } from "@/lib/server/tracking";
import { sendWelcomeEmail } from "@/lib/server/email";
import { after } from "next/server";
import { getUserMemberships } from "@/lib/server/purchases";
import { supabaseAdminRequest } from "@/lib/server/supabase";
import { authCallbackUrl, newPkce } from "@/lib/server/pkce";
import { getRequestOrigin } from "@/lib/server/supabase";
import { AuthLinkError, ownAuthEmails, sendResetEmail, sendSignupEmail, tooManyAuthEmails } from "@/lib/server/auth-links";

function friendlyAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) {
    return "Wrong email or password. Tap “Forgot password?” to set a new one, or continue with Google if you used Google before.";
  }
  if (/email not confirmed/i.test(message)) return "Confirm your email first: open the link we sent you, then sign in.";
  if (/already registered|already exists/i.test(message)) return "An account with this email already exists. Sign in, or use “Forgot password?”.";
  if (/rate limit|too many/i.test(message)) return "Too many attempts. Wait a minute and try again.";
  return message;
}

function noStoreHeaders() {
  return { "Cache-Control": "no-store" };
}

function authSession(value: unknown): value is SupabaseSession & { user: SupabaseUser } {
  if (!value || typeof value !== "object") return false;
  const session = value as Partial<SupabaseSession> & { user?: SupabaseUser };
  return (
    typeof session.access_token === "string" &&
    typeof session.refresh_token === "string" &&
    !!session.user &&
    typeof session.user.id === "string"
  );
}

interface ContactRow { full_name: string | null; phone: string | null }

/**
 * Everything the app needs when it opens, in one round trip: the user, their
 * memberships and whether we still need their phone. Each extra part is optional,
 * so a slow table never blocks sign-in; the app falls back to its own requests.
 */
async function accountPayload(user: SupabaseUser) {
  const [memberships, contactRows] = await Promise.all([
    getUserMemberships(user.id).catch((error) => {
      console.error("Could not load memberships with the session.", error);
      return null;
    }),
    supabaseAdminRequest<ContactRow[]>(
      `sportlab_accounts?select=full_name,phone&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
    ).catch(() => null),
    recordAccount(user),
  ]);
  return {
    user: publicUser(user),
    ...(memberships
      ? { memberships, disciplines: memberships.filter((m) => m.active).map((m) => m.discipline) }
      : {}),
    ...(contactRows ? { contact: { name: contactRows[0]?.full_name ?? "", phone: contactRows[0]?.phone ?? "" } } : {}),
  };
}

export async function GET(request: Request) {
  const { accessToken, refreshToken } = readSessionTokens(request);
  try {
    getSupabaseAuthConfig();
    if (accessToken) {
      const user = await getSupabaseUser(accessToken);
      if (user) {
        return Response.json(await accountPayload(user), { headers: noStoreHeaders() });
      }
    }
    if (!refreshToken) {
      return clearSessionCookies(
        Response.json({ user: null }, { headers: noStoreHeaders() }),
        request
      );
    }

    const response = await supabaseAuthRequest("token?grant_type=refresh_token", {
      method: "POST",
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!response.ok) {
      return clearSessionCookies(
        Response.json({ user: null }, { headers: noStoreHeaders() }),
        request
      );
    }
    const session: unknown = await response.json();
    if (!authSession(session)) {
      throw new Error("Supabase returned an invalid refreshed session.");
    }
    return setSessionCookies(
      Response.json(await accountPayload(session.user), { headers: noStoreHeaders() }),
      session,
      request
    );
  } catch (error) {
    console.error("Could not load the Sportlab account session.", error);
    return Response.json(
      { error: "Account service is unavailable. Try again shortly." },
      { status: 503, headers: noStoreHeaders() }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (body.mode === "logout") {
    return clearSessionCookies(Response.json({ ok: true }), request);
  }
  if (body.mode === "reset") {
    const resetEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail)) {
      return Response.json({ error: "Enter the email you signed up with." }, { status: 400 });
    }
    const origin = getRequestOrigin(request);
    if (ownAuthEmails()) {
      if (tooManyAuthEmails(resetEmail)) return Response.json({ error: "Too many requests. Wait a few minutes and try again." }, { status: 429 });
      try {
        await sendResetEmail(origin, resetEmail);
        return Response.json({ ok: true }, { headers: noStoreHeaders() });
      } catch (error) {
        console.error("Sportlab reset email failed.", error);
        return Response.json({ error: "Could not send the email. Try again shortly." }, { status: 503 });
      }
    }
    const pkce = newPkce(origin);
    try {
      const redirect = encodeURIComponent(authCallbackUrl(origin, "reset"));
      const response = await supabaseAuthRequest(`recover?redirect_to=${redirect}`, {
        method: "POST",
        body: JSON.stringify({ email: resetEmail, code_challenge: pkce.challenge, code_challenge_method: "s256" }),
      });
      if (response.status === 429) return Response.json({ error: "Too many requests. Wait a minute and try again." }, { status: 429 });
      // Same answer whether or not the email has an account, so nobody can probe for accounts.
      const reply = Response.json({ ok: true }, { headers: noStoreHeaders() });
      reply.headers.append("Set-Cookie", pkce.cookie);
      return reply;
    } catch (error) {
      console.error("Password reset request failed.", error);
      return Response.json({ error: "Account service is unavailable. Try again shortly." }, { status: 503 });
    }
  }

  if (body.mode === "update_password") {
    const newPassword = typeof body.password === "string" ? body.password : "";
    if (newPassword.length < 8 || newPassword.length > 128) {
      return Response.json({ error: "Use a password of at least 8 characters." }, { status: 400 });
    }
    const { accessToken } = readSessionTokens(request);
    if (!accessToken) return Response.json({ error: "Open the reset link from your email again." }, { status: 401 });
    try {
      const response = await supabaseAuthRequest("user", {
        method: "PUT",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ password: newPassword }),
      });
      const result = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (!response.ok) {
        const message = typeof result.msg === "string" ? result.msg : typeof result.message === "string" ? result.message : "Could not change the password.";
        return Response.json({ error: friendlyAuthError(message) }, { status: response.status >= 500 ? 502 : response.status });
      }
      return Response.json({ ok: true, user: publicUser(result as unknown as SupabaseUser) }, { headers: noStoreHeaders() });
    } catch (error) {
      console.error("Password update failed.", error);
      return Response.json({ error: "Account service is unavailable. Try again shortly." }, { status: 503 });
    }
  }

  if (body.mode !== "signup" && body.mode !== "login") {
    return Response.json({ error: "Choose sign up or sign in." }, { status: 400 });
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) {
    return Response.json(
      { error: "Enter a valid email and a password of at least 8 characters." },
      { status: 400 }
    );
  }
  if (body.mode === "signup" && (!name || name.length > 60)) {
    return Response.json({ error: "Enter your name (up to 60 characters)." }, { status: 400 });
  }

  if (body.mode === "signup" && ownAuthEmails()) {
    // Sportlab's own confirmation email (from getsportlab.com); its link signs the user straight in.
    if (tooManyAuthEmails(email)) return Response.json({ error: "Too many requests. Wait a few minutes and try again." }, { status: 429 });
    try {
      await sendSignupEmail(getRequestOrigin(request), { email, password, name });
      return Response.json({ user: null, confirmationRequired: true }, { status: 202, headers: noStoreHeaders() });
    } catch (error) {
      if (error instanceof AuthLinkError && error.status >= 400 && error.status < 500) {
        return Response.json({ error: friendlyAuthError(error.message) }, { status: error.status === 422 ? 409 : error.status });
      }
      console.error("Sportlab sign-up email failed.", error);
      return Response.json({ error: "Could not send the confirmation email. Try again shortly." }, { status: 503 });
    }
  }

  try {
    // Sign-up confirmation links come back to Sportlab and sign the user straight in (PKCE).
    const origin = getRequestOrigin(request);
    const pkce = body.mode === "signup" ? newPkce(origin) : null;
    const path =
      body.mode === "signup"
        ? `signup?redirect_to=${encodeURIComponent(authCallbackUrl(origin, "confirm"))}`
        : "token?grant_type=password";
    const authBody =
      body.mode === "signup"
        ? { email, password, data: { full_name: name }, code_challenge: pkce!.challenge, code_challenge_method: "s256" }
        : { email, password };
    const response = await supabaseAuthRequest(path, {
      method: "POST",
      body: JSON.stringify(authBody),
    });
    const result = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      const message =
        typeof result.msg === "string"
          ? result.msg
          : typeof result.message === "string"
            ? result.message
            : "Account request failed.";
      const status = response.status >= 400 && response.status < 500 ? response.status : 502;
      return Response.json({ error: friendlyAuthError(message) }, { status });
    }

    if (authSession(result)) {
      // recordAccount runs inside accountPayload below.
    } else if (body.mode === "signup") {
      const pending = (result.user ?? result) as { id?: string; email?: string };
      await recordAccount({ id: pending.id, email: pending.email });
    }

    if (!authSession(result)) {
      const pending = Response.json(
        {
          user: result.user ? publicUser(result.user as SupabaseUser) : null,
          confirmationRequired: body.mode === "signup",
        },
        { status: body.mode === "signup" ? 202 : 502, headers: noStoreHeaders() }
      );
      if (pkce) pending.headers.append("Set-Cookie", pkce.cookie);
      return pending;
    }

    const payload = await accountPayload(result.user);
    // Sent once per account, after the response, so signing in never waits for email.
    after(() => sendWelcomeEmail({ id: payload.user.id, email: payload.user.email, name: payload.user.name }));
    return setSessionCookies(
      Response.json(payload, { headers: noStoreHeaders() }),
      result,
      request
    );
  } catch (error) {
    console.error("Sportlab account request failed.", error);
    return Response.json(
      { error: "Account service is unavailable. Try again shortly." },
      { status: 503, headers: noStoreHeaders() }
    );
  }
}
