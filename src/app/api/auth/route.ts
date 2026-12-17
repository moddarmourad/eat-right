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

export async function GET(request: Request) {
  const { accessToken, refreshToken } = readSessionTokens(request);
  try {
    getSupabaseAuthConfig();
    if (accessToken) {
      const user = await getSupabaseUser(accessToken);
      if (user) {
        await recordAccount(user);
        return Response.json({ user: publicUser(user) }, { headers: noStoreHeaders() });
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
    await recordAccount(session.user);
    return setSessionCookies(
      Response.json({ user: publicUser(session.user) }, { headers: noStoreHeaders() }),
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

  try {
    const path =
      body.mode === "signup" ? "signup" : "token?grant_type=password";
    const authBody =
      body.mode === "signup"
        ? { email, password, data: { full_name: name } }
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
      return Response.json({ error: message }, { status });
    }

    if (authSession(result)) {
      await recordAccount(result.user);
    } else if (body.mode === "signup") {
      const pending = (result.user ?? result) as { id?: string; email?: string };
      await recordAccount({ id: pending.id, email: pending.email });
    }

    if (!authSession(result)) {
      return Response.json(
        {
          user: result.user ? publicUser(result.user as SupabaseUser) : null,
          confirmationRequired: body.mode === "signup",
        },
        { status: body.mode === "signup" ? 202 : 502, headers: noStoreHeaders() }
      );
    }

    return setSessionCookies(
      Response.json({ user: publicUser(result.user) }, { headers: noStoreHeaders() }),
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
