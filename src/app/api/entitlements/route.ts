import { getUserMemberships } from "@/lib/server/purchases";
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
    const memberships = await getUserMemberships(user.id);
    const disciplines = memberships.filter((m) => m.active).map((m) => m.discipline);
    return Response.json({ disciplines, memberships }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load Sportlab discipline entitlements.", error);
    return Response.json(
      { error: "Could not load your purchases. Try again shortly." },
      { status: 503 }
    );
  }
}
