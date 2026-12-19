import { forwardReceived, verifyResendWebhook } from "@/lib/server/inbox";

/** Resend calls this when mail arrives for @getsportlab.com. */
export async function POST(request: Request) {
  const secret = process.env.RESEND_INBOUND_SECRET;
  if (!secret) return Response.json({ error: "Inbox is not set up." }, { status: 503 });
  const body = await request.text();
  if (body.length > 200_000 || !verifyResendWebhook(body, request.headers, secret)) {
    return Response.json({ error: "Invalid signature." }, { status: 401 });
  }
  let event: { type?: string; data?: { email_id?: string } };
  try {
    event = JSON.parse(body);
  } catch {
    return Response.json({ error: "Bad JSON." }, { status: 400 });
  }
  if (event.type !== "email.received" || !event.data?.email_id) return Response.json({ ignored: true });
  try {
    await forwardReceived(event.data.email_id);
  } catch (error) {
    console.error("Inbound email could not be forwarded.", error);
    return Response.json({ error: "Forward failed." }, { status: 500 }); // Resend retries
  }
  return Response.json({ ok: true });
}
