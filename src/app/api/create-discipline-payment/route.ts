import {
  createPendingPurchase,
  getUserEntitlements,
  isPaidDiscipline,
} from "@/lib/server/purchases";
import {
  getAuthenticatedUser,
  getRequestOrigin,
  isSameOriginRequest,
} from "@/lib/server/supabase";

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
  if (!isPaidDiscipline(body.discipline)) {
    return Response.json({ error: "Choose a paid discipline." }, { status: 400 });
  }

  const apiKey = process.env.ZIINA_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "Secure checkout is not configured yet." }, { status: 503 });
  }

  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return Response.json({ error: "Sign in before starting checkout." }, { status: 401 });
    }
    const owned = await getUserEntitlements(user.id);
    if (owned.includes(body.discipline)) {
      return Response.json({ error: "This discipline is already unlocked." }, { status: 409 });
    }

    const origin = getRequestOrigin(request);
    const response = await fetch("https://api-v2.ziina.com/api/payment_intent", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: 12000,
        currency_code: "AED",
        message: `Sportlab — ${body.discipline} lifetime access`,
        success_url: `${origin}/index.html?payment=success`,
        cancel_url: `${origin}/index.html?payment=cancel`,
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error(`Ziina payment creation failed with status ${response.status}.`);
      return Response.json(
        { error: "Ziina could not start checkout. Try again shortly." },
        { status: 502 }
      );
    }

    const intent = (await response.json()) as {
      id?: unknown;
      embedded_url?: unknown;
    };
    if (typeof intent.id !== "string" || typeof intent.embedded_url !== "string") {
      console.error("Ziina returned a payment intent without its required checkout fields.");
      return Response.json({ error: "Ziina returned an invalid checkout response." }, { status: 502 });
    }

    let embeddedUrl: URL;
    try {
      embeddedUrl = new URL(intent.embedded_url);
    } catch {
      return Response.json({ error: "Ziina returned an invalid checkout URL." }, { status: 502 });
    }
    if (embeddedUrl.origin !== "https://pay.ziina.com") {
      console.error("Ziina returned an unexpected embedded checkout origin.");
      return Response.json({ error: "Ziina returned an invalid checkout URL." }, { status: 502 });
    }
    embeddedUrl.searchParams.set("version", "latest");

    await createPendingPurchase({
      userId: user.id,
      intentId: intent.id,
      discipline: body.discipline,
    });
    return Response.json({
      intentId: intent.id,
      embeddedUrl: embeddedUrl.toString(),
    });
  } catch (error) {
    console.error("Could not create the Sportlab discipline payment.", error);
    return Response.json(
      { error: "Could not start checkout. Try again shortly." },
      { status: 503 }
    );
  }
}
