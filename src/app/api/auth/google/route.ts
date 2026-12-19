import { startOAuth } from "@/lib/server/oauth";

// Starts "Sign in with Google" (see startOAuth).
export async function GET(request: Request) {
  return startOAuth(request, "google");
}
