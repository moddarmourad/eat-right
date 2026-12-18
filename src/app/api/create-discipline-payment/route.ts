import {
  createPendingPurchase,
  getUserMemberships,
  isPaidDiscipline,
  MONTHLY_PRICE_FILS,
  RENEW_WINDOW_DAYS,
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
    // Renewing is allowed in the last days of a month; earlier it would only stack up months.
    const current = (await getUserMemberships(user.id)).find((m) => m.discipline === body.discipline);
    if (current?.active && current.expiresAt && Date.parse(current.expiresAt) - Date.now() > RENEW_WINDOW_DAYS * 86400000) {
      return Response.json(
        { error: `${body.discipline} is active until ${new Date(current.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dubai" })}. You can renew in the last ${RENEW_WINDOW_DAYS} days.` },
        { status: 409 }
      );
    }

    const origin = getRequestOrigin(request);
    const response = await fetch("https://api-v2.ziina.com/api/payment_intent", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: MONTHLY_PRICE_FILS,
        currency_code: "AED",
        message: `Sportlab — ${body.discipline} monthly access (30 days)`,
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
      redirect_url?: unknown;
    };
    if (typeof intent.id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(intent.id)) {
      console.error("Ziina returned a payment intent without a valid id.");
      return Response.json({ error: "Ziina returned an invalid checkout response." }, { status: 502 });
    }

    // Send the buyer to Ziina's hosted payment page. Ziina's embedded checkout refuses to load
    // inside this site, and its hosted page cannot be framed, so a full-page redirect is used.
    let checkoutUrl: URL;
    try {
      checkoutUrl = new URL(
        typeof intent.redirect_url === "string" && intent.redirect_url
          ? intent.redirect_url
          : `https://pay.ziina.com/payment_intent/${encodeURIComponent(intent.id)}`
      );
    } catch {
      return Response.json({ error: "Ziina returned an invalid checkout URL." }, { status: 502 });
    }
    if (checkoutUrl.origin !== "https://pay.ziina.com") {
      console.error("Ziina returned an unexpected checkout origin.");
      return Response.json({ error: "Ziina returned an invalid checkout URL." }, { status: 502 });
    }

    await createPendingPurchase({
      userId: user.id,
      intentId: intent.id,
      discipline: body.discipline,
    });
    return Response.json({
      intentId: intent.id,
      checkoutUrl: checkoutUrl.toString(),
    });
  } catch (error) {
    console.error("Could not create the Sportlab discipline payment.", error);
    return Response.json(
      { error: "Could not start checkout. Try again shortly." },
      { status: 503 }
    );
  }
}
