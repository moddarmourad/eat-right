import { connection } from "next/server";
import { supabaseAdminRequest } from "@/lib/server/supabase";

/**
 * Public member count for the homepage. Returns null until there are enough real accounts to be
 * worth showing, and only a rounded-down figure after that ("120+"), never the exact number.
 */
const SHOW_FROM = 100;
const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; members: number | null } | null = null;

function roundDown(n: number): number {
  if (n >= 1000) return Math.floor(n / 100) * 100;
  return Math.floor(n / 10) * 10;
}

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "public, max-age=300, s-maxage=600" };
  if (cached && Date.now() - cached.at < TTL_MS) return Response.json({ members: cached.members }, { headers });
  try {
    const rows = await supabaseAdminRequest<{ user_id: string }[]>("sportlab_accounts?select=user_id&limit=100000");
    const total = Array.isArray(rows) ? rows.length : 0;
    cached = { at: Date.now(), members: total >= SHOW_FROM ? roundDown(total) : null };
    return Response.json({ members: cached.members }, { headers });
  } catch (error) {
    console.error("Member count failed.", error);
    return Response.json({ members: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
