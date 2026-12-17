import { adminConfigured, checkPassword, isLockedOut, setAdminCookie } from "@/lib/server/admin";
import { isSameOriginRequest } from "@/lib/server/supabase";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  if (!adminConfigured()) {
    return Response.json({ error: "The admin password is not set on the server yet." }, { status: 503 });
  }
  if (isLockedOut(request)) {
    return Response.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }
  let password = "";
  try {
    const body = (await request.json()) as { password?: unknown };
    password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (!checkPassword(request, password)) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return Response.json({ error: "Wrong password." }, { status: 401 });
  }
  return setAdminCookie(Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } }), request);
}
