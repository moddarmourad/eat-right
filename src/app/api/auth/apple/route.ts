import { connection } from "next/server";
import { startOAuth } from "@/lib/server/oauth";
import { getRequestOrigin } from "@/lib/server/supabase";

/**
 * "Sign in with Apple". Switched on with APPLE_SIGNIN_ENABLED=1 once the Apple provider is set up in
 * Supabase (it needs an Apple Developer account). ?check=1 tells the app whether to show the button.
 */
export async function GET(request: Request) {
  await connection();
  const enabled = process.env.APPLE_SIGNIN_ENABLED === "1";
  if (new URL(request.url).searchParams.get("check") === "1") {
    return Response.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!enabled) {
    return Response.redirect(`${getRequestOrigin(request)}/?auth_error=${encodeURIComponent("Sign in with Apple is coming soon.")}`, 303);
  }
  return startOAuth(request, "apple");
}
