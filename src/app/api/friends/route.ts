import { getAuthenticatedUser, isSameOriginRequest } from "@/lib/server/supabase";
import { recordEvent } from "@/lib/server/tracking";
import {
  EMOJIS,
  MAX_FRIENDS,
  addFriendship,
  cleanName,
  clientDay,
  ensureProfile,
  findByCode,
  friendIds,
  leaderboard,
  normalizeCode,
  removeFriendship,
  saveDays,
  updateProfile,
  type DayInput,
  type Profile,
} from "@/lib/server/friends";

const NO_STORE = { "Cache-Control": "no-store" };
// At most 20 friend-code lookups an hour per account on this server instance.
const lookups = new Map<string, number[]>();

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

function int(value: unknown, min: number, max: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

function publicProfile(p: Profile) {
  return { name: p.display_name, emoji: p.emoji, code: p.friend_code };
}

async function board(profile: Profile, day: string) {
  return { me: publicProfile(profile), emojis: EMOJIS, board: await leaderboard(profile, day) };
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return json({ error: "Sign in to see your friends' leaderboard." }, 401);
    const profile = await ensureProfile(user.id, user.email);
    const day = clientDay(new URL(request.url).searchParams.get("day"));
    return json(await board(profile, day));
  } catch (error) {
    console.error("Could not load the friends leaderboard.", error);
    return json({ error: "The leaderboard is unavailable right now. Try again shortly." }, 503);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return json({ error: "Request not allowed." }, 403);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Send the request as JSON." }, 400);
  }

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return json({ error: "Sign in to use friends and leaderboards." }, 401);
    let profile = await ensureProfile(user.id, user.email);
    const day = clientDay(body.day);
    const action = body.action;

    if (action === "sync") {
      // Days from this week and last week only; the server works out the points itself.
      const earliest = new Date(`${day}T00:00:00Z`).getTime() - 13 * 86_400_000;
      const latest = new Date(`${day}T00:00:00Z`).getTime();
      const seen = new Set<string>();
      const days: DayInput[] = (Array.isArray(body.days) ? body.days : [])
        .slice(0, 14)
        .flatMap((raw): DayInput[] => {
          const d = raw as Record<string, unknown>;
          const date = typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? d.day : "";
          const t = date ? new Date(`${date}T00:00:00Z`).getTime() : NaN;
          if (!date || !(t >= earliest && t <= latest) || seen.has(date)) return [];
          seen.add(date);
          return [{
            day: date,
            food_entries: int(d.food_entries, 0, 60),
            water_ml: int(d.water_ml, 0, 10000),
            water_goal: int(d.water_goal, 1500, 4500),
            workouts: int(d.workouts, 0, 5),
            sessions: int(d.sessions, 0, 5),
          }];
        });
      await saveDays(user.id, days);
      return json(await board(profile, day));
    }

    if (action === "add") {
      const now = Date.now();
      const times = (lookups.get(user.id) ?? []).filter((t) => now - t < 3_600_000);
      if (times.length >= 20) return json({ error: "Too many tries. Wait a while and try again." }, 429);
      times.push(now);
      lookups.set(user.id, times);
      if (lookups.size > 5000) lookups.clear();

      const code = normalizeCode(body.code);
      if (code.length !== 6) return json({ error: "Friend codes have 6 letters and numbers." }, 400);
      if (code === profile.friend_code) return json({ error: "That's your own code. Share it with a friend instead." }, 400);
      const friend = await findByCode(code);
      if (!friend) return json({ error: "No one has that friend code. Check it and try again." }, 404);
      const current = await friendIds(user.id);
      if (!current.includes(friend.user_id)) {
        if (current.length >= MAX_FRIENDS) return json({ error: `You can have up to ${MAX_FRIENDS} friends.` }, 400);
        await addFriendship(user.id, friend.user_id);
        await recordEvent("friend_added", body.platform === "play" ? "play" : "web").catch(() => {});
      }
      return json({ added: friend.display_name, ...(await board(profile, day)) });
    }

    if (action === "remove") {
      const friend = await findByCode(normalizeCode(body.code));
      if (friend && friend.user_id !== user.id) await removeFriendship(user.id, friend.user_id);
      return json(await board(profile, day));
    }

    if (action === "profile") {
      const name = cleanName(body.name);
      if (name.length < 2) return json({ error: "Use 2 to 24 characters for your name." }, 400);
      const emoji = typeof body.emoji === "string" && EMOJIS.includes(body.emoji) ? body.emoji : profile.emoji;
      profile = await updateProfile(user.id, name, emoji);
      return json(await board(profile, day));
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Friends request failed.", error);
    return json({ error: "Friends are unavailable right now. Try again shortly." }, 503);
  }
}
