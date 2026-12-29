import { supabaseAdminRequest } from "@/lib/server/supabase";

export const trackedEvents = [
  "app_open",
  "workout_generated",
  "food_search",
  "food_logged",
  "meal_generated",
  "macros_calculated",
  "weight_logged",
  "water_logged",
  "session_started",
  "reminders_set",
  "session_finished",
  "friend_added",
  "leaderboard_viewed",
  "plan_created",
  "meal_scanned",
  "coach_message",
  "coach_action",
  // Website visitors (anonymous, counted in the browser: no IP or id is stored).
  "site_visit",
  "new_visitor",
  "page_view",
  "view_guide",
  "view_food_diary",
  // Invite a friend (share sheet, WhatsApp or copied link).
  "invite_shared",
  "group_created",
  "group_joined",
  "community_post",
  "session_scheduled",
] as const;

export type TrackedEvent = (typeof trackedEvents)[number];

export function isTrackedEvent(value: unknown): value is TrackedEvent {
  return typeof value === "string" && trackedEvents.includes(value as TrackedEvent);
}

/** Store an anonymous usage count. No user id, IP address or personal data is saved. */
export async function recordEvent(event: TrackedEvent, platform: "web" | "play"): Promise<void> {
  await supabaseAdminRequest<void>("sportlab_events", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ event, platform }),
  });
}

/** Remember that this person uses Sportlab, for the admin panel's account list. */
export async function recordAccount(user: { id?: string; email?: string }): Promise<void> {
  if (!user.id || !user.email) return;
  try {
    await supabaseAdminRequest<void>("sportlab_accounts?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ user_id: user.id, email: user.email, last_seen_at: new Date().toISOString() }),
    });
  } catch (error) {
    // Tracking must never block signing in.
    console.error("Could not record the Sportlab account.", error);
  }
}
