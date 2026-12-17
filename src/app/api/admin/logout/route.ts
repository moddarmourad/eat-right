import { clearAdminCookie } from "@/lib/server/admin";
import { isSameOriginRequest } from "@/lib/server/supabase";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  return clearAdminCookie(Response.json({ ok: true }), request);
}
