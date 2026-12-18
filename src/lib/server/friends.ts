import { randomInt } from "node:crypto";
import { supabaseAdminRequest } from "@/lib/server/supabase";

// Friend codes avoid look-alike characters (0/O, 1/I).
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MAX_FRIENDS = 50;
export const EMOJIS = ["💪", "🔥", "⚡", "🏃", "🏋️", "🚴", "🥊", "⚽", "🏀", "🧘", "🦁", "🐺", "🦅", "🚀", "⭐", "👑"];

export interface Profile {
  user_id: string;
  display_name: string;
  emoji: string;
  friend_code: string;
}

export interface DayInput {
  day: string;
  food_entries: number;
  water_ml: number;
  water_goal: number;
  workouts: number;
  sessions: number;
}

interface ScoreRow {
  user_id: string;
  day: string;
  points: number;
  water_ml: number;
  water_goal: number;
  workouts: number;
  sessions: number;
  food_entries: number;
}

const enc = encodeURIComponent;

function newCode(): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export function normalizeCode(value: unknown): string {
  return typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) : "";
}

export function cleanName(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f<>"'`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 24)
    : "";
}

/** Points for one day: logging food, drinking to the water goal, training and finishing guided sessions. */
export function pointsFor(d: DayInput): number {
  const food = d.food_entries >= 3 ? 20 : d.food_entries >= 1 ? 10 : 0;
  const water = Math.min(20, Math.floor((d.water_ml / Math.max(1, d.water_goal)) * 20));
  const workout = Math.min(d.workouts, 1) * 20;
  const sessions = Math.min(d.sessions, 2) * 30;
  return food + water + workout + sessions;
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Monday to Sunday of the week that contains `day` (YYYY-MM-DD). */
export function weekOf(day: string): { start: string; end: string } {
  const d = new Date(`${day}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7;
  const start = new Date(d.getTime() - offset * 86_400_000);
  const end = new Date(start.getTime() + 6 * 86_400_000);
  return { start: isoDay(start), end: isoDay(end) };
}

/** The user's local day, if it is within a day of the server's date. */
export function clientDay(value: unknown): string {
  const today = new Date();
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const diff = Math.abs(new Date(`${value}T12:00:00Z`).getTime() - today.getTime());
    if (diff <= 40 * 3_600_000) return value;
  }
  return isoDay(today);
}

function defaultName(email: string | undefined): string {
  void email; // Never derive a public name from the email address.
  return `Athlete ${randomInt(100, 1000)}`;
}

export async function getProfile(userId: string): Promise<Profile | null> {
  const rows = await supabaseAdminRequest<Profile[]>(
    `sportlab_profiles?user_id=eq.${enc(userId)}&select=user_id,display_name,emoji,friend_code`
  );
  return rows[0] ?? null;
}

export async function ensureProfile(userId: string, email?: string): Promise<Profile> {
  const existing = await getProfile(userId);
  if (existing) return existing;
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const rows = await supabaseAdminRequest<Profile[]>(
        "sportlab_profiles?on_conflict=user_id&select=user_id,display_name,emoji,friend_code",
        {
          method: "POST",
          headers: { Prefer: "return=representation,resolution=ignore-duplicates" },
          body: JSON.stringify({ user_id: userId, display_name: defaultName(email), emoji: "💪", friend_code: newCode() }),
        }
      );
      if (rows[0]) return rows[0];
      const again = await getProfile(userId);
      if (again) return again;
    } catch (error) {
      lastError = error; // Most likely a friend-code collision: try another code.
    }
  }
  throw lastError ?? new Error("Could not create a profile.");
}

export async function updateProfile(userId: string, name: string, emoji: string): Promise<Profile> {
  const rows = await supabaseAdminRequest<Profile[]>(
    `sportlab_profiles?user_id=eq.${enc(userId)}&select=user_id,display_name,emoji,friend_code`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ display_name: name, emoji, updated_at: new Date().toISOString() }),
    }
  );
  if (!rows[0]) throw new Error("Profile not found.");
  return rows[0];
}

export async function friendIds(userId: string): Promise<string[]> {
  const rows = await supabaseAdminRequest<Array<{ friend_id: string }>>(
    `sportlab_friends?user_id=eq.${enc(userId)}&select=friend_id&limit=${MAX_FRIENDS}`
  );
  return rows.map((row) => row.friend_id);
}

export async function findByCode(code: string): Promise<Profile | null> {
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  const rows = await supabaseAdminRequest<Profile[]>(
    `sportlab_profiles?friend_code=eq.${enc(code)}&select=user_id,display_name,emoji,friend_code`
  );
  return rows[0] ?? null;
}

export async function addFriendship(a: string, b: string): Promise<void> {
  await supabaseAdminRequest("sportlab_friends?on_conflict=user_id,friend_id", {
    method: "POST",
    headers: { Prefer: "return=minimal,resolution=ignore-duplicates" },
    body: JSON.stringify([
      { user_id: a, friend_id: b },
      { user_id: b, friend_id: a },
    ]),
  });
}

export async function removeFriendship(a: string, b: string): Promise<void> {
  const both = `or=(and(user_id.eq.${a},friend_id.eq.${b}),and(user_id.eq.${b},friend_id.eq.${a}))`;
  await supabaseAdminRequest(`sportlab_friends?${both}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}

export async function saveDays(userId: string, days: DayInput[]): Promise<void> {
  if (!days.length) return;
  const now = new Date().toISOString();
  await supabaseAdminRequest("sportlab_daily_scores?on_conflict=user_id,day", {
    method: "POST",
    headers: { Prefer: "return=minimal,resolution=merge-duplicates" },
    body: JSON.stringify(days.map((d) => ({ user_id: userId, ...d, points: pointsFor(d), updated_at: now }))),
  });
}

export interface BoardRow {
  me: boolean;
  code: string;
  name: string;
  emoji: string;
  points: number;
  today: number;
  waterDays: number;
  workouts: number;
  sessions: number;
  activeDays: number;
}

export async function leaderboard(me: Profile, today: string): Promise<{ start: string; end: string; rows: BoardRow[] }> {
  const { start, end } = weekOf(today);
  const ids = await friendIds(me.user_id);
  const everyone = [me.user_id, ...ids];
  const list = everyone.map(enc).join(",");
  const [profiles, scores] = await Promise.all([
    ids.length
      ? supabaseAdminRequest<Profile[]>(`sportlab_profiles?user_id=in.(${list})&select=user_id,display_name,emoji,friend_code`)
      : Promise.resolve([me]),
    supabaseAdminRequest<ScoreRow[]>(
      `sportlab_daily_scores?user_id=in.(${list})&day=gte.${start}&day=lte.${end}` +
        "&select=user_id,day,points,water_ml,water_goal,workouts,sessions,food_entries"
    ),
  ]);
  const rows = profiles.map((p): BoardRow => {
    const mine = scores.filter((s) => s.user_id === p.user_id);
    return {
      me: p.user_id === me.user_id,
      code: p.friend_code,
      name: p.display_name,
      emoji: p.emoji,
      points: mine.reduce((sum, s) => sum + s.points, 0),
      today: mine.filter((s) => s.day === today).reduce((sum, s) => sum + s.points, 0),
      waterDays: mine.filter((s) => s.water_ml >= s.water_goal).length,
      workouts: mine.reduce((sum, s) => sum + Math.min(s.workouts, 1) + Math.min(s.sessions, 2), 0),
      sessions: mine.reduce((sum, s) => sum + s.sessions, 0),
      activeDays: mine.filter((s) => s.points > 0).length,
    };
  });
  rows.sort((a, b) => b.points - a.points || b.activeDays - a.activeDays || a.name.localeCompare(b.name));
  return { start, end, rows };
}
