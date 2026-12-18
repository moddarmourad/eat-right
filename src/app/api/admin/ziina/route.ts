import { isAdmin } from "@/lib/server/admin";
import { getRequestOrigin, isSameOriginRequest } from "@/lib/server/supabase";

const NO_STORE = { "Cache-Control": "no-store" };

function status() {
  return {
    apiKey: Boolean(process.env.ZIINA_API_KEY),
    webhookSecret: Boolean(process.env.ZIINA_WEBHOOK_SECRET),
  };
}

/** Shows whether Ziina is configured, without revealing any key. */
export async function GET(request: Request) {
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: NO_STORE });
  return Response.json(status(), { headers: NO_STORE });
}

/** Registers this site's payment webhook with Ziina, using the keys stored on the server. */
export async function POST(request: Request) {
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: NO_STORE });
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request not allowed." }, { status: 403, headers: NO_STORE });
  const apiKey = process.env.ZIINA_API_KEY;
  const secret = process.env.ZIINA_WEBHOOK_SECRET;
  if (!apiKey || !secret) {
    return Response.json({ ...status(), error: "Add ZIINA_API_KEY in Vercel first." }, { status: 400, headers: NO_STORE });
  }

  const url = `${getRequestOrigin(request)}/api/ziina-webhook`;
  const response = await fetch("https://api-v2.ziina.com/api/webhook", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, secret }),
    cache: "no-store",
  });
  let detail = "";
  try {
    const body = (await response.json()) as { message?: unknown; error?: unknown };
    detail = String(body.message ?? body.error ?? "").slice(0, 200);
  } catch {
    /* empty body */
  }
  if (response.status === 401 || response.status === 403) {
    return Response.json({ ...status(), ziinaStatus: response.status, error: "Ziina refused the API key. Check it is a live key with write access.", detail }, { status: 502, headers: NO_STORE });
  }
  if (!response.ok) {
    return Response.json({ ...status(), ziinaStatus: response.status, error: "Ziina did not accept the webhook.", detail }, { status: 502, headers: NO_STORE });
  }
  return Response.json({ ...status(), connected: true, webhook: url }, { headers: NO_STORE });
}
