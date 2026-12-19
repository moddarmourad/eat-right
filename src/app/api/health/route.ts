import { connection } from "next/server";
import { supabaseAdminRequest } from "@/lib/server/supabase";

/**
 * For uptime monitors: 200 with "status: ok" when the app and its database both answer,
 * 503 otherwise. Reveals nothing beyond up or down.
 */
export async function GET() {
  await connection(); // always check live, never serve a cached answer
  const headers = { "Cache-Control": "no-store" };
  try {
    await Promise.race([
      supabaseAdminRequest<unknown[]>("sportlab_accounts?select=user_id&limit=1"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Database check timed out.")), 5000)),
    ]);
    return Response.json({ status: "ok" }, { headers });
  } catch (error) {
    console.error("Health check failed.", error);
    return Response.json({ status: "down" }, { status: 503, headers });
  }
}
