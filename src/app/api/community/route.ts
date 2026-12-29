import { hasContact,
  cleanGroupInput, cleanMultiline, COMMUNITY_SPORTS, countSince, decodePhoto, deletePhotos, displayNameFor, hasLink,
  isMember, loadGroup, postModeError, restrictionFor, TEAM_ID, notifyNewPost, notifyNewSession, notifyRsvp, publicGroup, q, signPhotos, touchGroup, uploadPhoto, UUID,
  type GroupRow, type PostRow, type SessionRow,
} from "@/lib/server/community";
import { after } from "next/server";
import { cleanText } from "@/lib/server/reviews";
import { getAuthenticatedUser, isSameOriginRequest, supabaseAdminRequest } from "@/lib/server/supabase";

const noStore = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });
const HIDE_AFTER_REPORTS = 3;

/**
 * GET ?view=home[&sport=X]: groups to browse (public) and, when signed in, the groups you are in.
 * GET ?view=group&id=G: one group; members also get the chat and the upcoming training sessions.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    const user = await getAuthenticatedUser(request).catch(() => null);
    if (params.get("view") === "group") {
      if (!user) return fail("Sign in to open groups.", 401);
      const restriction = await restrictionFor(user.id);
      if (restriction === "ban") return fail("Your access to groups has been turned off by Sportlab.", 403);
      const group = await loadGroup(params.get("id") ?? "");
      if (!group) return fail("This group no longer exists.", 404);
      const member = await isMember(group.id, user.id);
      const now = Date.now();
      const sessions = await supabaseAdminRequest<SessionRow[]>(
        `sportlab_group_sessions?select=*&group_id=eq.${q(group.id)}&hidden=is.false&starts_at=gt.${q(new Date(now - 3 * 3600_000).toISOString())}&order=starts_at.asc&limit=20`
      );
      if (!member) {
        return Response.json({ group: publicGroup(group), member: false, upcoming: sessions.length, canDelete: false }, { headers: noStore });
      }
      const [posts, rsvps] = await Promise.all([
        supabaseAdminRequest<PostRow[]>(
          `sportlab_group_posts?select=*&group_id=eq.${q(group.id)}&hidden=is.false&order=created_at.desc&limit=50`
        ),
        sessions.length
          ? supabaseAdminRequest<{ session_id: string; user_id: string; display_name: string }[]>(
              `sportlab_session_rsvps?select=session_id,user_id,display_name&session_id=in.(${sessions.map((s) => q(s.id)).join(",")})&order=created_at.asc`
            )
          : Promise.resolve([]),
      ]);
      const photos = await signPhotos(posts.map((p) => p.photo_path).filter((p): p is string => !!p));
      return Response.json({
        group: publicGroup(group),
        member: true,
        muted: restriction === "mute",
        canDelete: group.created_by === user.id && !group.official,
        posts: posts.reverse().map((p) => ({
          id: p.id, name: p.display_name, text: p.body, photo: p.photo_path ? photos.get(p.photo_path) ?? null : null,
          at: p.created_at, mine: p.user_id === user.id, team: p.user_id === TEAM_ID,
        })),
        sessions: sessions.map((s) => {
          const going = rsvps.filter((r) => r.session_id === s.id);
          return {
            id: s.id, title: s.title, place: s.place, notes: s.notes, startsAt: s.starts_at, host: s.display_name,
            mine: s.user_id === user.id, going: going.length, imGoing: going.some((r) => r.user_id === user.id),
            people: going.slice(0, 8).map((r) => r.display_name),
          };
        }),
      }, { headers: noStore });
    }

    const sport = params.get("sport") ?? "";
    const sportFilter = COMMUNITY_SPORTS.includes(sport) ? `&sport=eq.${q(sport)}` : "";
    const groups = await supabaseAdminRequest<GroupRow[]>(
      `sportlab_groups?select=*&hidden=is.false${sportFilter}&order=official.desc,member_count.desc,last_activity_at.desc&limit=60`
    );
    let mine: string[] = [];
    if (user) {
      const rows = await supabaseAdminRequest<{ group_id: string }[]>(
        `sportlab_group_members?select=group_id&user_id=eq.${q(user.id)}&limit=100`
      );
      mine = rows.map((r) => r.group_id);
    }
    const myGroups = mine.length
      ? await supabaseAdminRequest<GroupRow[]>(
          `sportlab_groups?select=*&hidden=is.false&id=in.(${mine.map(q).join(",")})&order=last_activity_at.desc`
        )
      : [];
    return Response.json({
      signedIn: !!user,
      sports: COMMUNITY_SPORTS,
      myGroups: myGroups.map(publicGroup),
      groups: groups.map((g) => ({ ...publicGroup(g), joined: mine.includes(g.id) })),
    }, { headers: noStore });
  } catch (error) {
    console.error("Could not load the community.", error);
    return fail("Could not load the community. Try again shortly.", 503);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return fail("Request origin is not allowed.", 403);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return fail("Send a valid request.", 400);
  }
  const action = typeof body.action === "string" ? body.action : "";
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return fail("Sign in first.", 401);
    const restriction = await restrictionFor(user.id);
    if (restriction === "ban" && action !== "leave") return fail("Your access to groups has been turned off by Sportlab.", 403);
    if (restriction === "mute" && ["create_group", "post", "create_session"].includes(action)) {
      return fail("You can't send messages or create sessions right now. Sportlab has muted your account in groups.", 403);
    }

    if (["join", "create_group", "post", "create_session", "rsvp"].includes(action) && !(await hasContact(user.id))) {
      return Response.json(
        { error: "Add your name and phone number first.", needContact: true },
        { status: 428, headers: noStore }
      );
    }

    if (action === "create_group") {
      const input = cleanGroupInput(body);
      if (!input.sport) return fail("Pick a sport.", 400);
      if (input.name.length < 3) return fail("Give the group a name (3 characters or more).", 400);
      if (hasLink(`${input.name} ${input.city} ${input.description}`)) return fail("Links are not allowed in groups.", 400);
      const recent = await supabaseAdminRequest<{ id: string }[]>(
        `sportlab_groups?select=id&created_by=eq.${q(user.id)}&created_at=gt.${q(new Date(Date.now() - 86400_000).toISOString())}`
      );
      if (recent.length >= 3) return fail("You can create up to 3 groups a day.", 429);
      const name = await displayNameFor(user.id);
      const rows = await supabaseAdminRequest<GroupRow[]>("sportlab_groups", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...input, created_by: user.id }),
      });
      const group = rows[0];
      await supabaseAdminRequest<void>("sportlab_group_members", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ group_id: group.id, user_id: user.id, display_name: name }),
      });
      return Response.json({ ok: true, id: group.id }, { headers: noStore });
    }

    if (action === "join" || action === "leave") {
      const group = await loadGroup(String(body.groupId ?? ""));
      if (!group) return fail("This group no longer exists.", 404);
      if (action === "join") {
        const joined = await supabaseAdminRequest<{ group_id: string }[]>(
          `sportlab_group_members?select=group_id&user_id=eq.${q(user.id)}&limit=101`
        );
        if (joined.length >= 100) return fail("You are in 100 groups already. Leave one to join another.", 429);
        await supabaseAdminRequest<void>("sportlab_group_members", {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
          body: JSON.stringify({ group_id: group.id, user_id: user.id, display_name: await displayNameFor(user.id) }),
        });
      } else {
        await supabaseAdminRequest<void>(
          `sportlab_group_members?group_id=eq.${q(group.id)}&user_id=eq.${q(user.id)}`,
          { method: "DELETE", headers: { Prefer: "return=minimal" } }
        );
      }
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "delete_group") {
      const group = await loadGroup(String(body.groupId ?? ""));
      if (!group || group.created_by !== user.id || group.official) return fail("Only the person who created a group can delete it.", 403);
      await supabaseAdminRequest<void>(`sportlab_groups?id=eq.${q(group.id)}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ hidden: true }),
      });
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "post") {
      const group = await loadGroup(String(body.groupId ?? ""));
      if (!group) return fail("This group no longer exists.", 404);
      if (!(await isMember(group.id, user.id))) return fail("Join the group to post.", 403);
      const modeErrorPost = postModeError(group);
      if (modeErrorPost) return fail(modeErrorPost, 403);
      const text = cleanMultiline(body.text, 1000);
      const photo = decodePhoto(body.photo);
      if (photo === "invalid") return fail("That photo could not be used. Try another one.", 400);
      if (!text && !photo) return fail("Write something or add a photo.", 400);
      if (hasLink(text)) return fail("Links are not allowed in groups.", 400);
      if ((await countSince("sportlab_group_posts", user.id, 10 * 60_000)) >= 20) {
        return fail("You are posting very fast. Wait a few minutes.", 429);
      }
      const photoPath = photo ? await uploadPhoto(group.id, photo) : null;
      const author = await displayNameFor(user.id);
      await supabaseAdminRequest<void>("sportlab_group_posts", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ group_id: group.id, user_id: user.id, display_name: author, body: text, photo_path: photoPath }),
      });
      await touchGroup(group.id);
      after(() => notifyNewPost(group, user.id, author, text, !!photoPath).catch((e) => console.error("Post alerts failed.", e)));
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "delete_post") {
      const id = String(body.postId ?? "");
      if (!UUID.test(id)) return fail("Post not found.", 404);
      const rows = await supabaseAdminRequest<PostRow[]>(
        `sportlab_group_posts?select=*&id=eq.${q(id)}&user_id=eq.${q(user.id)}&limit=1`
      );
      if (!rows[0]) return fail("You can only delete your own posts.", 403);
      await supabaseAdminRequest<void>(`sportlab_group_posts?id=eq.${q(id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      if (rows[0].photo_path) await deletePhotos([rows[0].photo_path]);
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "report") {
      const id = String(body.postId ?? "");
      if (!UUID.test(id)) return fail("Post not found.", 404);
      const rows = await supabaseAdminRequest<PostRow[]>(`sportlab_group_posts?select=*&id=eq.${q(id)}&limit=1`);
      const post = rows[0];
      if (!post || !(await isMember(post.group_id, user.id))) return fail("Post not found.", 404);
      if (post.user_id === user.id) return fail("You cannot report your own post.", 400);
      await supabaseAdminRequest<void>("sportlab_community_reports", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ post_id: id, user_id: user.id }),
      });
      const reports = await supabaseAdminRequest<{ user_id: string }[]>(`sportlab_community_reports?select=user_id&post_id=eq.${q(id)}`);
      await supabaseAdminRequest<void>(`sportlab_group_posts?id=eq.${q(id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ report_count: reports.length, ...(reports.length >= HIDE_AFTER_REPORTS && post.user_id !== TEAM_ID ? { hidden: true } : {}) }),
      });
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "create_session") {
      const group = await loadGroup(String(body.groupId ?? ""));
      if (!group) return fail("This group no longer exists.", 404);
      if (!(await isMember(group.id, user.id))) return fail("Join the group to schedule a session.", 403);
      const modeErrorSession = postModeError(group);
      if (modeErrorSession) return fail(modeErrorSession.replace("post", "schedule sessions").replace("new messages", "new sessions"), 403);
      const title = cleanText(body.title, 80);
      const place = cleanText(body.place, 120);
      const notes = cleanText(body.notes, 300);
      const startsAt = Date.parse(String(body.startsAt ?? ""));
      if (title.length < 3) return fail("Give the session a title.", 400);
      if (!Number.isFinite(startsAt) || startsAt < Date.now() - 5 * 60_000) return fail("Pick a date and time in the future.", 400);
      if (startsAt > Date.now() + 120 * 86400_000) return fail("Sessions can be up to 4 months ahead.", 400);
      if (hasLink(`${title} ${place} ${notes}`)) return fail("Links are not allowed in sessions.", 400);
      if ((await countSince("sportlab_group_sessions", user.id, 86400_000)) >= 10) return fail("You can schedule up to 10 sessions a day.", 429);
      const name = await displayNameFor(user.id);
      const rows = await supabaseAdminRequest<SessionRow[]>("sportlab_group_sessions", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ group_id: group.id, user_id: user.id, display_name: name, title, place, notes, starts_at: new Date(startsAt).toISOString() }),
      });
      await supabaseAdminRequest<void>("sportlab_session_rsvps", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify({ session_id: rows[0].id, user_id: user.id, display_name: name }),
      });
      await touchGroup(group.id);
      after(() => notifyNewSession(group, rows[0]).catch((e) => console.error("Session alerts failed.", e)));
      return Response.json({ ok: true }, { headers: noStore });
    }

    if (action === "rsvp" || action === "delete_session") {
      const id = String(body.sessionId ?? "");
      if (!UUID.test(id)) return fail("Session not found.", 404);
      const rows = await supabaseAdminRequest<SessionRow[]>(`sportlab_group_sessions?select=*&id=eq.${q(id)}&hidden=is.false&limit=1`);
      const session = rows[0];
      if (!session || !(await isMember(session.group_id, user.id))) return fail("Session not found.", 404);
      if (action === "delete_session") {
        if (session.user_id !== user.id) return fail("Only the host can cancel a session.", 403);
        await supabaseAdminRequest<void>(`sportlab_group_sessions?id=eq.${q(id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      } else if (body.going === true) {
        const name = await displayNameFor(user.id);
        await supabaseAdminRequest<void>("sportlab_session_rsvps", {
          method: "POST",
          headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
          body: JSON.stringify({ session_id: id, user_id: user.id, display_name: name }),
        });
        after(() => notifyRsvp(session, name, user.id).catch((e) => console.error("RSVP alert failed.", e)));
      } else {
        await supabaseAdminRequest<void>(
          `sportlab_session_rsvps?session_id=eq.${q(id)}&user_id=eq.${q(user.id)}`,
          { method: "DELETE", headers: { Prefer: "return=minimal" } }
        );
      }
      return Response.json({ ok: true }, { headers: noStore });
    }

    return fail("Unknown action.", 400);
  } catch (error) {
    console.error(`Community action ${action || "unknown"} failed.`, error);
    return fail("Something went wrong. Try again shortly.", 503);
  }
}
