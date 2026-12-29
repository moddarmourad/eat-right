import { isAdmin } from "@/lib/server/admin";
import { deletePhotos, signPhotos, UUID, type GroupRow, type PostRow } from "@/lib/server/community";
import { isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };

/** Recent community posts (reported ones first) and every group, for moderation. */
export async function GET(request: Request) {
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  try {
    const [posts, groups] = await Promise.all([
      supabaseAdminRequest<PostRow[]>("sportlab_group_posts?select=*&order=report_count.desc,created_at.desc&limit=200"),
      supabaseAdminRequest<GroupRow[]>("sportlab_groups?select=*&order=created_at.desc&limit=300"),
    ]);
    const groupName = new Map(groups.map((g) => [g.id, g.name]));
    const photos = await signPhotos(posts.map((p) => p.photo_path).filter((p): p is string => !!p));
    return Response.json({
      posts: posts.map((p) => ({
        id: p.id, group: groupName.get(p.group_id) ?? "", name: p.display_name, text: p.body,
        photo: p.photo_path ? photos.get(p.photo_path) ?? null : null, hidden: p.hidden, reports: p.report_count, at: p.created_at,
      })),
      groups: groups.map((g) => ({ id: g.id, name: g.name, sport: g.sport, city: g.city, members: g.member_count, official: g.official, hidden: g.hidden, at: g.created_at })),
    }, { headers: noStore });
  } catch (error) {
    console.error("Could not load the community for the admin.", error);
    return Response.json({ error: "Could not load the community." }, { status: 503, headers: noStore });
  }
}

/** Hide, show or delete a post; hide or show a group. */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request origin is not allowed." }, { status: 403, headers: noStore });
  if (!isAdmin(request)) return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  let body: { id?: unknown; kind?: unknown; action?: unknown };
  try { body = await request.json(); } catch { body = {}; }
  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : "";
  const kind = body.kind === "group" ? "group" : "post";
  const action = String(body.action);
  if (!id || !["hide", "show", "delete"].includes(action) || (kind === "group" && action === "delete")) {
    return Response.json({ error: "Unknown item or action." }, { status: 400, headers: noStore });
  }
  const table = kind === "group" ? "sportlab_groups" : "sportlab_group_posts";
  try {
    if (action === "delete") {
      const rows = await supabaseAdminRequest<PostRow[]>(`sportlab_group_posts?select=photo_path&id=eq.${id}`);
      await supabaseAdminRequest<void>(`sportlab_group_posts?id=eq.${id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      if (rows[0]?.photo_path) await deletePhotos([rows[0].photo_path]);
    } else {
      await supabaseAdminRequest<void>(`${table}?id=eq.${id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ hidden: action === "hide" }),
      });
    }
    return Response.json({ ok: true }, { headers: noStore });
  } catch (error) {
    console.error("Could not update the community item.", error);
    return Response.json({ error: "Could not update this item." }, { status: 503, headers: noStore });
  }
}
