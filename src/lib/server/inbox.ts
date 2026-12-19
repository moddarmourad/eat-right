import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * hello@getsportlab.com: Resend receives mail for the domain and calls /api/inbound-email.
 * The message is forwarded to the owner's private inbox (INBOX_FORWARD_TO), with Reply-To set to
 * the sender, so replying from that inbox reaches the person who wrote in.
 */
const RESEND = "https://api.resend.com";

export function resendFetch(path: string, init: RequestInit = {}) {
  return fetch(`${RESEND}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
    cache: "no-store",
  });
}

/** Svix signature check used by Resend webhooks. */
export function verifyResendWebhook(body: string, headers: Headers, secret: string, now = Date.now()): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures || !secret.startsWith("whsec_")) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.slice(6), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signatures.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

interface ReceivedEmail {
  id: string; from: string; to: string[]; subject?: string | null; html?: string | null; text?: string | null;
  attachments?: { filename?: string }[];
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Fetches a received email and forwards it to the owner. */
export async function forwardReceived(emailId: string): Promise<void> {
  const to = process.env.INBOX_FORWARD_TO;
  if (!to) throw new Error("INBOX_FORWARD_TO is not set.");
  const res = await resendFetch(`/emails/receiving/${encodeURIComponent(emailId)}`);
  if (!res.ok) throw new Error(`Could not read received email (${res.status}).`);
  const mail = (await res.json()) as ReceivedEmail;
  const files = (mail.attachments || []).map((a) => a.filename).filter(Boolean);
  const banner = `From: ${mail.from}\nTo: ${(mail.to || []).join(", ")}${files.length ? `\nAttachments (open in Resend): ${files.join(", ")}` : ""}`;
  const html = `<div style="font:13px/1.5 -apple-system,Segoe UI,sans-serif;color:#475569;border-bottom:1px solid #e2e8f0;padding:0 0 10px;margin:0 0 14px;white-space:pre-line">${escapeHtml(banner)}</div>${mail.html || `<pre style="white-space:pre-wrap;font:14px/1.5 -apple-system,Segoe UI,sans-serif">${escapeHtml(mail.text || "")}</pre>`}`;
  const send = await resendFetch("/emails", {
    method: "POST",
    headers: { "Idempotency-Key": `inbound-${emailId}` },
    body: JSON.stringify({
      from: "Sportlab Inbox <hello@getsportlab.com>",
      to: [to],
      reply_to: mail.from,
      subject: `[Sportlab] ${mail.subject || "(no subject)"}`.slice(0, 250),
      html,
      text: `${banner}\n\n${mail.text || ""}`,
    }),
  });
  if (!send.ok) throw new Error(`Forward failed (${send.status}): ${(await send.text()).slice(0, 200)}`);
}
