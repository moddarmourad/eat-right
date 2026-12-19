import { connection } from "next/server";
import { resendFetch } from "@/lib/server/inbox";

/** Operator-only setup for the hello@getsportlab.com inbox (Bearer CRON_SECRET). */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  return !!secret && request.headers.get("authorization") === `Bearer ${secret}`;
}

async function domain() {
  const list = await resendFetch("/domains");
  const body = await list.json().catch(() => ({}));
  if (!list.ok) return { error: `domains ${list.status}`, body };
  const d = (body.data || []).find((x: { name?: string }) => x.name === "getsportlab.com");
  if (!d) return { error: "getsportlab.com not found in Resend" };
  const one = await resendFetch(`/domains/${d.id}`);
  return { status: one.status, domain: await one.json().catch(() => null) };
}

export async function GET(request: Request) {
  await connection();
  if (!authorized(request)) return Response.json({ error: "Not allowed." }, { status: 401 });
  const webhooks = await resendFetch("/webhooks");
  return Response.json({ ...(await domain()), webhooks: { status: webhooks.status, body: await webhooks.json().catch(() => null) } });
}

export async function POST(request: Request) {
  await connection();
  if (!authorized(request)) return Response.json({ error: "Not allowed." }, { status: 401 });
  const step = new URL(request.url).searchParams.get("step");
  if (step === "enable") {
    const d = await domain();
    const id = (d as { domain?: { id?: string } }).domain?.id;
    if (!id) return Response.json(d, { status: 400 });
    const res = await resendFetch(`/domains/${id}`, { method: "PATCH", body: JSON.stringify({ capabilities: { receiving: "enabled" } }) });
    return Response.json({ status: res.status, body: await res.json().catch(() => null), after: await domain() });
  }
  if (step === "webhook") {
    const res = await resendFetch("/webhooks", {
      method: "POST",
      body: JSON.stringify({ endpoint: "https://getsportlab.com/api/inbound-email", events: ["email.received"] }),
    });
    return Response.json({ status: res.status, body: await res.json().catch(() => null) });
  }
  return Response.json({ error: "Unknown step." }, { status: 400 });
}
