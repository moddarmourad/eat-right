import { getUserEntitlements } from "@/lib/server/purchases";
import {
  getSupabaseUser,
  readSessionTokens,
} from "@/lib/server/supabase";

export async function GET(request: Request) {
  const { accessToken } = readSessionTokens(request);
  try {
    const user = accessToken ? await getSupabaseUser(accessToken) : null;
    if (!user) {
      return Response.json({ error: "Sign in to view your purchases." }, { status: 401 });
    }
    const disciplines = await getUserEntitlements(user.id);
    return Response.json({ disciplines }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load Sportlab discipline entitlements.", error);
    return Response.json(
      { error: "Could not load your purchases. Try again shortly." },
      { status: 503 }
    );
  }
}
