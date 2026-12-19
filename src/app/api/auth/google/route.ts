import { connection } from "next/server";
import { startOAuth } from "@/lib/server/oauth";

/**
 * Starts "Sign in with Google" (see startOAuth). ?check=1 tells the app whether to use Google's own
 * sign-in button instead, which shows "getsportlab.com" to the person rather than the database host.
 * That needs GOOGLE_GIS_ENABLED=1 and the site listed under Authorized JavaScript origins of the
 * Google OAuth client that Supabase uses.
 */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("check") === "1") {
    await connection();
    const clientId = process.env.GOOGLE_CLIENT_ID || "";
    const gis = process.env.GOOGLE_GIS_ENABLED === "1" && /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId);
    return Response.json({ gis, clientId: gis ? clientId : null }, { headers: { "Cache-Control": "no-store" } });
  }
  return startOAuth(request, "google");
}
