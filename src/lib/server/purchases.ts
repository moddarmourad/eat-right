import { after } from "next/server";
import { sendMembershipConfirmedEmail } from "@/lib/server/email";
import { supabaseAdminRequest } from "@/lib/server/supabase";

export const paidDisciplines = [
  "Muay Thai",
  "BJJ",
  "MMA",
  "Wrestling",
  "Boxing",
  "CrossFit",
  "Hyrox",
] as const;

/**
 * AED 50 (in fils) buys 30 days of one discipline. A member's very first payment unlocks every paid
 * discipline for those 30 days (done in the sportlab_grant_month database function).
 * Ziina has no subscriptions, so members renew by paying again.
 */
export const MONTHLY_PRICE_FILS = 5000;
export const RENEW_WINDOW_DAYS = 7;

export type PaidDiscipline = (typeof paidDisciplines)[number];

export function isPaidDiscipline(value: unknown): value is PaidDiscipline {
  return (
    typeof value === "string" &&
    paidDisciplines.includes(value as PaidDiscipline)
  );
}

interface Purchase {
  id: string;
  user_id: string;
  ziina_intent_id: string;
  discipline: PaidDiscipline;
  amount: number;
  currency_code: string;
  status: "pending" | "completed" | "failed" | "canceled";
}

export interface Membership {
  discipline: PaidDiscipline;
  expiresAt: string | null;
  active: boolean;
}

/** Every discipline the user has ever paid for, with whether its 30 days are still running. */
export async function getUserMemberships(userId: string): Promise<Membership[]> {
  const query = new URLSearchParams({
    select: "discipline,expires_at",
    user_id: `eq.${userId}`,
  });
  const rows = await supabaseAdminRequest<{ discipline: PaidDiscipline; expires_at: string | null }[]>(
    `sportlab_discipline_entitlements?${query}`
  );
  const now = Date.now();
  return rows.map((row) => ({
    discipline: row.discipline,
    expiresAt: row.expires_at,
    // Access without an expiry never existed for monthly plans; treat it as expired.
    active: row.expires_at != null && Date.parse(row.expires_at) > now,
  }));
}

/** Disciplines with access right now. */
export async function getUserEntitlements(userId: string): Promise<PaidDiscipline[]> {
  return (await getUserMemberships(userId)).filter((m) => m.active).map((m) => m.discipline);
}

export async function createPendingPurchase(input: {
  userId: string;
  intentId: string;
  discipline: PaidDiscipline;
}): Promise<Purchase> {
  const rows = await supabaseAdminRequest<Purchase[]>(
    "sportlab_discipline_purchases",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        user_id: input.userId,
        ziina_intent_id: input.intentId,
        discipline: input.discipline,
        amount: MONTHLY_PRICE_FILS,
        currency_code: "AED",
        status: "pending",
      }),
    }
  );
  const purchase = rows[0];
  if (!purchase) throw new Error("Supabase did not return the saved purchase.");
  return purchase;
}

export async function findPurchaseByIntent(
  intentId: string,
  userId?: string
): Promise<Purchase | null> {
  const query = new URLSearchParams({
    select: "id,user_id,ziina_intent_id,discipline,amount,currency_code,status",
    ziina_intent_id: `eq.${intentId}`,
    limit: "1",
  });
  if (userId) query.set("user_id", `eq.${userId}`);
  const rows = await supabaseAdminRequest<Purchase[]>(
    `sportlab_discipline_purchases?${query}`
  );
  return rows[0] ?? null;
}

export async function setPurchaseStatus(
  purchase: Purchase,
  status: Purchase["status"]
): Promise<void> {
  const query = new URLSearchParams({ id: `eq.${purchase.id}` });
  await supabaseAdminRequest<void>(
    `sportlab_discipline_purchases?${query}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status,
        ...(status === "completed" ? { paid_at: new Date().toISOString() } : {}),
      }),
    }
  );
}

/**
 * Marks the purchase paid and adds 30 days of access, in one database step that runs once per
 * purchase: the Ziina webhook and the in-app check can both arrive without doubling the time.
 */
export async function grantEntitlement(purchase: Purchase): Promise<void> {
  const expiresAt = await supabaseAdminRequest<string | null>("rpc/sportlab_grant_month", {
    method: "POST",
    body: JSON.stringify({ p_purchase: purchase.id }),
  });
  // The database returns the new expiry only the first time, so the email goes out once.
  if (typeof expiresAt === "string") {
    after(() => sendPaymentEmail(purchase, expiresAt));
  }
}

async function sendPaymentEmail(purchase: Purchase, expiresAt: string): Promise<void> {
  try {
    const rows = await supabaseAdminRequest<{ email: string; full_name: string | null }[]>(
      `sportlab_accounts?select=email,full_name&user_id=eq.${encodeURIComponent(purchase.user_id)}&limit=1`
    );
    const account = rows[0];
    if (!account?.email) return;
    // The first payment's 30 days cover every discipline, all linked to this purchase.
    const covered = await supabaseAdminRequest<{ discipline: string }[]>(
      `sportlab_discipline_entitlements?select=discipline&purchase_id=eq.${encodeURIComponent(purchase.id)}`
    );
    await sendMembershipConfirmedEmail({
      allAccess: covered.length > 1,
      purchaseId: purchase.id,
      userId: purchase.user_id,
      email: account.email,
      name: account.full_name,
      discipline: purchase.discipline,
      expiresAt,
    });
  } catch (error) {
    console.error("Could not send the membership email.", error);
  }
}
