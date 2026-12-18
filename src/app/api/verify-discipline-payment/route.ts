import {
  findPurchaseByIntent,
  grantEntitlement,
  setPurchaseStatus,
} from "@/lib/server/purchases";
import { getAuthenticatedUser, isSameOriginRequest } from "@/lib/server/supabase";
import { getZiinaPaymentIntent } from "@/lib/server/ziina";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const intentId = typeof body.intentId === "string" ? body.intentId : "";
  if (!intentId || intentId.length > 128) {
    return Response.json({ error: "A valid payment intent is required." }, { status: 400 });
  }

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return Response.json({ error: "Sign in to verify this purchase." }, { status: 401 });
    }
    const purchase = await findPurchaseByIntent(intentId, user.id);
    if (!purchase) {
      return Response.json({ error: "This payment is not linked to your account." }, { status: 404 });
    }

    const intent = await getZiinaPaymentIntent(intentId);
    if (intent.id !== intentId || intent.amount !== purchase.amount || intent.currency_code !== "AED") {
      console.error("Ziina payment details did not match the stored discipline purchase.");
      return Response.json({ error: "Payment details could not be verified." }, { status: 409 });
    }

    const status = intent.status.toLowerCase();
    if (status === "completed") {
      await grantEntitlement(purchase);
      return Response.json({ verified: true, discipline: purchase.discipline });
    }
    if (status === "failed" || status === "canceled") {
      await setPurchaseStatus(purchase, status);
    }
    return Response.json({ verified: false, status }, { status: 202 });
  } catch (error) {
    console.error("Could not verify the Sportlab discipline payment.", error);
    return Response.json(
      { error: "Payment verification is unavailable. Please try again shortly." },
      { status: 503 }
    );
  }
}
