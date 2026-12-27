import { isAdmin } from "@/lib/server/admin";
import { supabaseAdminRequest } from "@/lib/server/supabase";

interface AccountRow {
  user_id: string; email: string; created_at: string; last_seen_at: string;
  full_name: string | null; phone: string | null;
}
interface PurchaseRow {
  id: string; user_id: string; discipline: string; amount: number; currency_code: string;
  status: string; created_at: string; paid_at: string | null;
}
interface EntitlementRow { user_id: string; discipline: string; granted_at: string; expires_at: string | null }
interface PlanRow { user_id: string; plan: { month?: string; sport?: string; days?: unknown[]; done?: Record<string, unknown> } | null; updated_at: string }
interface EventRow { day: string; event: string; platform: string; total: number }

function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const noStore = { "Cache-Control": "no-store" };
  if (!isAdmin(request)) {
    return Response.json({ error: "Sign in to the admin panel." }, { status: 401, headers: noStore });
  }
  try {
    const since = daysAgo(59);
    const [accounts, purchases, entitlements, events, plans] = await Promise.all([
      supabaseAdminRequest<AccountRow[]>("sportlab_accounts?select=user_id,email,full_name,phone,created_at,last_seen_at&order=created_at.desc&limit=5000"),
      supabaseAdminRequest<PurchaseRow[]>("sportlab_discipline_purchases?select=id,user_id,discipline,amount,currency_code,status,created_at,paid_at&order=created_at.desc&limit=5000"),
      supabaseAdminRequest<EntitlementRow[]>("sportlab_discipline_entitlements?select=user_id,discipline,granted_at,expires_at&limit=10000"),
      supabaseAdminRequest<EventRow[]>(`sportlab_events_daily?select=day,event,platform,total&day=gte.${since}&limit=10000`),
      supabaseAdminRequest<PlanRow[]>("sportlab_plans?select=user_id,plan,updated_at&limit=5000"),
    ]);
    const now = Date.now();
    const membershipsByUser = new Map<string, { discipline: string; expiresAt: string | null; active: boolean }[]>();
    for (const e of entitlements) {
      const active = !e.expires_at || Date.parse(e.expires_at) > now;
      membershipsByUser.set(e.user_id, [...(membershipsByUser.get(e.user_id) ?? []), { discipline: e.discipline, expiresAt: e.expires_at, active }]);
    }
    const planByUser = new Map(plans.map((p) => {
      const plan = p.plan ?? {};
      const done = plan.done && typeof plan.done === "object" ? Object.keys(plan.done).length : 0;
      return [p.user_id, { month: plan.month ?? "", sport: plan.sport ?? "", daysPerWeek: Array.isArray(plan.days) ? plan.days.length : 0, done }];
    }));

    const emailById = new Map(accounts.map((a) => [a.user_id, a.email]));
    const completed = purchases.filter((p) => p.status === "completed");
    const revenueFils = completed.reduce((sum, p) => sum + p.amount, 0);
    const today = daysAgo(0);
    const weekAgo = daysAgo(6);

    const byDiscipline: Record<string, { unlocks: number; revenue: number }> = {};
    for (const p of completed) {
      byDiscipline[p.discipline] ??= { unlocks: 0, revenue: 0 };
      byDiscipline[p.discipline].unlocks += 1;
      byDiscipline[p.discipline].revenue += p.amount / 100;
    }

    const unlocksByUser = new Map<string, string[]>();
    for (const e of entitlements) {
      if (!e.expires_at || Date.parse(e.expires_at) > now) {
        unlocksByUser.set(e.user_id, [...(unlocksByUser.get(e.user_id) ?? []), e.discipline]);
      }
    }
    const week = 7 * 86400000;

    const signupsByDay: Record<string, number> = {};
    for (const a of accounts) {
      const day = a.created_at.slice(0, 10);
      if (day >= since) signupsByDay[day] = (signupsByDay[day] ?? 0) + 1;
    }

    const usageTotals: Record<string, number> = {};
    const usageByDay: Record<string, Record<string, number>> = {};
    const platformTotals: Record<string, number> = { web: 0, play: 0 };
    for (const e of events) {
      usageTotals[e.event] = (usageTotals[e.event] ?? 0) + e.total;
      usageByDay[e.day] ??= {};
      usageByDay[e.day][e.event] = (usageByDay[e.day][e.event] ?? 0) + e.total;
      if (e.event === "app_open") platformTotals[e.platform] = (platformTotals[e.platform] ?? 0) + e.total;
    }

    const countEvent = (event: string, from: string) =>
      events.filter((e) => e.event === event && e.day >= from).reduce((sum, e) => sum + e.total, 0);
    const visitDays = events.filter((e) => e.event === "site_visit").map((e) => e.day).sort();

    return Response.json(
      {
        generatedAt: new Date().toISOString(),
        summary: {
          accounts: accounts.length,
          newAccounts7d: accounts.filter((a) => a.created_at.slice(0, 10) >= weekAgo).length,
          activeAccounts7d: accounts.filter((a) => a.last_seen_at.slice(0, 10) >= weekAgo).length,
          revenueAed: revenueFils / 100,
          revenueAed7d: completed.filter((p) => (p.paid_at ?? p.created_at).slice(0, 10) >= weekAgo).reduce((s, p) => s + p.amount, 0) / 100,
          completedPurchases: completed.length,
          pendingPurchases: purchases.filter((p) => p.status === "pending").length,
          failedPurchases: purchases.filter((p) => p.status === "failed" || p.status === "canceled").length,
          appOpensToday: events.filter((e) => e.day === today && e.event === "app_open").reduce((s, e) => s + e.total, 0),
          visitorsToday: countEvent("site_visit", today),
          visits7d: countEvent("site_visit", weekAgo),
          newVisitorsToday: countEvent("new_visitor", today),
          newVisitors7d: countEvent("new_visitor", weekAgo),
          pageViewsToday: countEvent("page_view", today),
          pageViews7d: countEvent("page_view", weekAgo),
          invites7d: countEvent("invite_shared", weekAgo),
          visitorsCountedSince: visitDays[0] ?? null,
          payingMembers: unlocksByUser.size,
          expiringSoon: entitlements.filter((e) => e.expires_at && Date.parse(e.expires_at) > now && Date.parse(e.expires_at) - now <= week).length,
          missingPhone: accounts.filter((a) => !a.phone).length,
          plans: plans.length,
        },
        byDiscipline,
        signupsByDay,
        usageTotals,
        usageByDay,
        platformTotals,
        accounts: accounts.slice(0, 500).map((a) => ({
          userId: a.user_id,
          name: a.full_name ?? "",
          phone: a.phone ?? "",
          email: a.email,
          createdAt: a.created_at,
          lastSeenAt: a.last_seen_at,
          unlocked: unlocksByUser.get(a.user_id) ?? [],
          memberships: membershipsByUser.get(a.user_id) ?? [],
          plan: planByUser.get(a.user_id) ?? null,
        })),
        purchases: purchases.slice(0, 500).map((p) => ({
          userId: p.user_id,
          email: emailById.get(p.user_id) ?? "Unknown account",
          discipline: p.discipline,
          amountAed: p.amount / 100,
          status: p.status,
          createdAt: p.created_at,
          paidAt: p.paid_at,
        })),
      },
      { headers: noStore }
    );
  } catch (error) {
    console.error("Could not load admin stats.", error);
    return Response.json(
      { error: "Could not load data. Check that the Supabase keys are set on the server." },
      { status: 503, headers: noStore }
    );
  }
}
