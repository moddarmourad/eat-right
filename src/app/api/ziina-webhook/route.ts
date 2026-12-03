import { createHmac, timingSafeEqual } from "node:crypto";
import {
  findPurchaseByIntent,
  grantEntitlement,
} from "@/lib/server/purchases";
import { getZiinaPaymentIntent } from "@/lib/server/ziina";

export async function POST(request: Request) {
  const secret = process.env.ZIINA_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json({ error: "Webhook verification is not configured." }, { status: 503 });
  }

  const signature = request.headers.get("x-hmac-signature") ?? "";
  const rawBody = await request.text();
  if (rawBody.length > 65536 || !/^[a-f0-9]{64}$/i.test(signature)) {
    return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(signature, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: {
    event?: unknown;
    data?: { id?: unknown; status?: unknown };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Webhook body must be valid JSON." }, { status: 400 });
  }

  if (payload.event !== "payment_intent.status.updated") {
    return Response.json({ received: true });
  }
  const intentId = typeof payload.data?.id === "string" ? payload.data.id : "";
  if (!intentId || String(payload.data?.status).toLowerCase() !== "completed") {
    return Response.json({ received: true });
  }

  try {
    const purchase = await findPurchaseByIntent(intentId);
    if (!purchase) {
      console.error("Ziina webhook referenced an unknown discipline purchase.");
      return Response.json({ error: "Unknown payment intent." }, { status: 404 });
    }
    const intent = await getZiinaPaymentIntent(intentId);
    if (
      intent.id !== intentId ||
      intent.status.toLowerCase() !== "completed" ||
      intent.amount !== purchase.amount ||
      intent.currency_code !== purchase.currency_code
    ) {
      console.error("Ziina webhook did not match the verified purchase record.");
      return Response.json({ error: "Payment details could not be verified." }, { status: 409 });
    }
    await grantEntitlement(purchase);
    return Response.json({ received: true });
  } catch (error) {
    console.error("Could not process the Ziina payment webhook.", error);
    return Response.json({ error: "Webhook processing failed." }, { status: 503 });
  }
}
