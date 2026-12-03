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

interface Entitlement {
  discipline: PaidDiscipline;
}

export async function getUserEntitlements(
  userId: string
): Promise<PaidDiscipline[]> {
  const query = new URLSearchParams({
    select: "discipline",
    user_id: `eq.${userId}`,
  });
  const rows = await supabaseAdminRequest<Entitlement[]>(
    `sportlab_discipline_entitlements?${query}`
  );
  return rows.map((row) => row.discipline);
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
        amount: 12000,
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

export async function grantEntitlement(purchase: Purchase): Promise<void> {
  await setPurchaseStatus(purchase, "completed");
  const query = new URLSearchParams({
    on_conflict: "user_id,discipline",
  });
  await supabaseAdminRequest<void>(
    `sportlab_discipline_entitlements?${query}`,
    {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        user_id: purchase.user_id,
        discipline: purchase.discipline,
        purchase_id: purchase.id,
      }),
    }
  );
}
