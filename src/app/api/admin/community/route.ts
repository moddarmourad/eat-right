import { after } from "next/server";
import { isAdmin } from "@/lib/server/admin";
import {
  cleanMultiline, deletePhotos, loadGroup, notifyNewPost, signPhotos, TEAM_ID, TEAM_NAME, touchGroup, UUID,
  type GroupRow, type PostRow,
} from "@/lib/server/community";
import { isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });

interface Restriction { user_id: string; level: "mute" | "ban"; reason: string; until: string | null }

/** Recent posts (reported first), every group with its posting rule, and everyone in the community with their status. */
export async function GET(request: Request) {
  if (!isAdmin(request)) return fail("Sign in to the admin panel.", 401);
  try {
    const [posts, groups, members, restrictions] = await Promise.all([
      supabaseAdminRequest<PostRow[]>("sportlab_group_posts?select=*&order=report_count.desc,created_at.desc&limit=200"),
      supabaseAdminRequest<GroupRow[]>("sportlab_groups?select=*&order=official.desc,created_at.desc&limit=300"),
      supabaseAdminRequest<{ user_id: string; display_name: string; group_id: string }[]>("sportlab_group_members?select=user_id,display_name,group_id&limit=5000"),
      supabaseAdminRequest<Restriction[]>("sportlab_community_restrictions?select=*"),
    ]);
    const groupName = new Map(groups.map((g) => [g.id, g.name]));
    const photos = await signPhotos(posts.map((p) => p.photo_path).filter((p): p is string => !!p));

    const people = new Map<string, { id: string; name: string; groups: number; posts: number }>();
    for (const m of members) {
      const row = people.get(m.user_id) ?? { id: m.user_id, name: m.display_name, groups: 0, posts: 0 };
      row.groups += 1;
      people.set(m.user_id, row);
    }
    for (const p of posts) {
      if (p.user_id === TEAM_ID) continue;
      const row = people.get(p.user_id) ?? { id: p.user_id, name: p.display_name, groups: 0, posts: 0 };
      row.posts += 1;
      people.set(p.user_id, row);
    }
    for (const r of restrictions) if (!people.has(r.user_id)) people.set(r.user_id, { id: r.user_id, name: "Former member", groups: 0, posts: 0 });
    const ids = [...people.keys()];
    const accounts = ids.length
      ? await supabaseAdminRequest<{ user_id: string; email: string; full_name: string | null; phone: string | null }[]>(
          `sportlab_accounts?select=user_id,email,full_name,phone&user_id=in.(${ids.map(encodeURIComponent).join(",")})`
        )
      : [];
    const email = new Map(accounts.map((a) => [a.user_id, a.email]));
    const contact = new Map(accounts.map((a) => [a.user_id, a]));
    const status = new Map(restrictions.map((r) => [r.user_id, r]));

    return Response.json({
      posts: posts.map((p) => ({
        id: p.id, group: groupName.get(p.group_id) ?? "", name: p.display_name, text: p.body, team: p.user_id === TEAM_ID,
        userId: p.user_id === TEAM_ID ? null : p.user_id,
        photo: p.photo_path ? photos.get(p.photo_path) ?? null : null, hidden: p.hidden, reports: p.report_count, at: p.created_at,
      })),
      groups: groups.map((g) => ({
        id: g.id, name: g.name, sport: g.sport, city: g.city, members: g.member_count, official: g.official, hidden: g.hidden,
        postMode: g.post_mode ?? "everyone", at: g.created_at,
      })),
      people: [...people.values()]
        .map((p) => {
          const r = status.get(p.id);
          const active = r && (!r.until || Date.parse(r.until) > Date.now());
          const c = contact.get(p.id);
          return { ...p, name: c?.full_name || p.name, phone: c?.phone ?? "", email: email.get(p.id) ?? "", status: active ? r.level : "allowed", until: active ? r.until : null };
        })
        .sort((a, b) => (a.status === "allowed" ? 1 : 0) - (b.status === "allowed" ? 1 : 0) || b.posts - a.posts),
    }, { headers: noStore });
  } catch (error) {
    console.error("Could not load the community for the admin.", error);
    return fail("Could not load the community.", 503);
  }
}

/**
 * kind "post": hide | show | delete.
 * kind "group": hide | show | mode (mode: everyone | admins | closed).
 * kind "user": mute | ban | allow (days: optional length; empty means until you allow them again).
 * kind "announce": post as Sportlab Team in a group (groupId, text).
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return fail("Request origin is not allowed.", 403);
  if (!isAdmin(request)) return fail("Sign in to the admin panel.", 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { body = {}; }
  const kind = String(body.kind ?? "post");
  const action = String(body.action ?? "");
  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : "";
  try {
    if (kind === "announce") {
      const group = await loadGroup(String(body.groupId ?? ""));
      const text = cleanMultiline(body.text, 1000);
      if (!group) return fail("Pick a group.", 400);
      if (!text) return fail("Write the announcement.", 400);
      await supabaseAdminRequest<void>("sportlab_group_posts", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ group_id: group.id, user_id: TEAM_ID, display_name: TEAM_NAME, body: text }),
      });
      await touchGroup(group.id);
      after(() => notifyNewPost(group, TEAM_ID, TEAM_NAME, text, false).catch((e) => console.error("Announcement alerts failed.", e)));
      return Response.json({ ok: true }, { headers: noStore });
    }
    if (!id) return fail("Unknown item.", 400);

    if (kind === "user") {
      if (action === "allow") {
        await supabaseAdminRequest<void>(`sportlab_community_restrictions?user_id=eq.${id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      } else if (action === "mute" || action === "ban") {
        const days = Number(body.days);
        const until = Number.isFinite(days) && days > 0 && days <= 365 ? new Date(Date.now() + days * 86400_000).toISOString() : null;
        await supabaseAdminRequest<void>("sportlab_community_restrictions?on_conflict=user_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ user_id: id, level: action, reason: String(body.reason ?? "").slice(0, 200), until, created_at: new Date().toISOString() }),
        });
      } else return fail("Unknown action.", 400);
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (kind === "group") {
      let patch: Record<string, unknown>;
      if (action === "mode" && ["everyone", "admins", "closed"].includes(String(body.mode))) patch = { post_mode: body.mode };
      else if (action === "hide" || action === "show") patch = { hidden: action === "hide" };
      else return fail("Unknown action.", 400);
      await supabaseAdminRequest<void>(`sportlab_groups?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(patch) });
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "delete") {
      const rows = await supabaseAdminRequest<PostRow[]>(`sportlab_group_posts?select=photo_path&id=eq.${id}`);
      await supabaseAdminRequest<void>(`sportlab_group_posts?id=eq.${id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      if (rows[0]?.photo_path) await deletePhotos([rows[0].photo_path]);
    } else if (action === "hide" || action === "show") {
      await supabaseAdminRequest<void>(`sportlab_group_posts?id=eq.${id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ hidden: action === "hide" }),
      });
    } else return fail("Unknown action.", 400);
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("Could not update the community item.", error);
    return fail("Could not update this item.", 503);
  }
}
