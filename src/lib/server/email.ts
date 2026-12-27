import { supabaseAdminRequest } from "@/lib/server/supabase";

/**
 * Sportlab emails, sent through Resend. Every email has a key (for example
 * "welcome:<user>") and is sent at most once per key: the key is claimed in
 * sportlab_email_log first, and released again if sending fails so a later try can send it.
 * Without RESEND_API_KEY nothing is sent and nothing is claimed.
 */

const SITE = "https://getsportlab.com";
const FROM = process.env.EMAIL_FROM || "Sportlab <hello@getsportlab.com>";

interface Email {
  to: string;
  subject: string;
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function renderHtml(email: Email): string {
  const paragraphs = email.paragraphs
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#cbd5e1">${escapeHtml(p)}</p>`)
    .join("");
  const button = email.button
    ? `<p style="margin:22px 0 8px"><a href="${escapeHtml(email.button.url)}" style="display:inline-block;background:#22d3ee;color:#020617;font-weight:700;font-size:15px;text-decoration:none;padding:13px 22px;border-radius:12px">${escapeHtml(email.button.label)}</a></p>`
    : "";
  return `<!DOCTYPE html><html><body style="margin:0;background:#020617;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#020617;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#0f172a;border:1px solid #1e293b;border-radius:18px;padding:28px">
<tr><td>
<p style="margin:0 0 18px;font-size:13px;font-weight:800;letter-spacing:.14em;color:#22d3ee">SPORTLAB</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#f8fafc">${escapeHtml(email.heading)}</h1>
${paragraphs}${button}
<p style="margin:26px 0 0;font-size:12px;line-height:1.5;color:#64748b">Sportlab · workouts, round timer and monthly training plans for fighters in the UAE · <a href="${SITE}" style="color:#64748b">getsportlab.com</a></p>
</td></tr></table></td></tr></table></body></html>`;
}

function renderText(email: Email): string {
  return [email.heading, "", ...email.paragraphs, ...(email.button ? ["", `${email.button.label}: ${email.button.url}`] : []), "", "Sportlab · getsportlab.com"].join("\n");
}

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

async function deliver(email: Email, idempotencyKey: string): Promise<void> {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey.slice(0, 256),
    },
    body: JSON.stringify({ from: FROM, to: [email.to], subject: email.subject, html: renderHtml(email), text: renderText(email) }),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Resend refused the email with status ${response.status}: ${detail.slice(0, 300)}`);
  }
}

/** Operator test: sends one plain email and reports Resend's answer instead of hiding it. */
export async function sendTestEmail(to: string): Promise<{ ok: boolean; error?: string }> {
  if (!emailConfigured()) return { ok: false, error: "RESEND_API_KEY is not set." };
  try {
    await deliver({
      to,
      subject: "Sportlab email test ✅",
      heading: "Sportlab emails are working",
      paragraphs: ["This is a test from your Sportlab server. Welcome, payment and renewal emails will look like this."],
      button: { label: "Open Sportlab", url: SITE },
    }, `test:${Date.now()}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Send once per key. Returns true if it was sent now, false if skipped. Never throws. */
export async function sendOnce(key: string, kind: string, userId: string | null, email: Email): Promise<boolean> {
  if (!emailConfigured() || !email.to) return false;
  try {
    const claimed = await supabaseAdminRequest<unknown[]>("sportlab_email_log?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ key, kind, user_id: userId }),
    });
    if (!claimed?.length) return false; // already sent
  } catch (error) {
    console.error("Could not claim the email key.", error);
    return false;
  }
  try {
    await deliver(email, key);
    return true;
  } catch (error) {
    console.error(`Could not send the ${kind} email.`, error);
    await supabaseAdminRequest<void>(`sportlab_email_log?key=eq.${encodeURIComponent(key)}`, { method: "DELETE" }).catch(() => {});
    return false;
  }
}

function firstName(name: string | null | undefined): string {
  return (name || "").trim().split(/\s+/)[0] || "";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Dubai" });
}

export function sendWelcomeEmail(user: { id?: string; email?: string; name?: string }): Promise<boolean> {
  if (!user.id || !user.email) return Promise.resolve(false);
  const hi = firstName(user.name);
  return sendOnce(`welcome:${user.id}`, "welcome", user.id, {
    to: user.email,
    subject: "Welcome to Sportlab 🥊",
    heading: hi ? `Welcome to Sportlab, ${hi}` : "Welcome to Sportlab",
    paragraphs: [
      "Your account is ready. Here is the fastest way to get going:",
      "1. Open Train, pick your sport, level and minutes, then tap Start. The round timer and bell guide you through the session.",
      "2. Work out your daily calories and protein in Calories.",
      "3. Log your weight in Progress to watch your progress over time.",
      "A membership is AED 50 for 6 months: every sport (Boxing, Muay Thai, BJJ, MMA, Wrestling, CrossFit and Hyrox) plus a new training plan each month.",
    ],
    button: { label: "Start your first workout", url: SITE },
  });
}

export function sendMembershipConfirmedEmail(input: {
  purchaseId: string;
  userId: string;
  email: string;
  name?: string | null;
  discipline: string;
  expiresAt: string;
  /** Every payment unlocks every sport; kept for older callers. */
  allAccess?: boolean;
}): Promise<boolean> {
  const hi = firstName(input.name);
  return sendOnce(`paid:${input.purchaseId}`, "membership_confirmed", input.userId, {
    to: input.email,
    subject: "Your Sportlab membership is active ✅",
    heading: `Welcome to Sportlab${hi ? `, ${hi}` : ""}`,
    paragraphs: [
      `Thanks for your payment of AED 50. Every sport is unlocked until ${formatDate(input.expiresAt)}: Boxing, Muay Thai, MMA, BJJ, Wrestling, CrossFit and Hyrox.`,
      "Open Plan to see your training schedule for this month. A new one is made for you at the start of every month.",
      "Nothing renews automatically. We will email you a few days before your 6 months end.",
    ],
    button: { label: "Start training", url: SITE },
  });
}

export function sendRenewalReminderEmail(input: {
  userId: string;
  email: string;
  name?: string | null;
  discipline: string;
  expiresAt: string;
  /** Several sports end together (a membership unlocks every sport). One email covers them all. */
  allAccess?: boolean;
}): Promise<boolean> {
  const hi = firstName(input.name);
  const days = Math.max(1, Math.ceil((Date.parse(input.expiresAt) - Date.now()) / 86400000));
  if (input.allAccess) {
    return sendOnce(`renew:${input.userId}:all:${input.expiresAt.slice(0, 10)}`, "renewal_reminder", input.userId, {
      to: input.email,
      subject: `Your membership ends in ${days} day${days === 1 ? "" : "s"}`,
      heading: `${hi ? `${hi}, your` : "Your"} membership ends ${formatDate(input.expiresAt)}`,
      paragraphs: [
        "Keep every sport and your monthly training plan: renew for another 6 months for AED 50.",
        "Renewing early adds the 6 months on top of the days you have left, so you lose nothing.",
        "Open Sportlab, go to Train and tap Renew.",
      ],
      button: { label: "Renew my membership", url: SITE },
    });
  }
  return sendOnce(
    `renew:${input.userId}:${input.discipline}:${input.expiresAt.slice(0, 10)}`,
    "renewal_reminder",
    input.userId,
    {
      to: input.email,
      subject: `Your ${input.discipline} membership ends in ${days} day${days === 1 ? "" : "s"}`,
      heading: `${hi ? `${hi}, your` : "Your"} ${input.discipline} membership ends ${formatDate(input.expiresAt)}`,
      paragraphs: [
        "Renew for AED 50 to unlock every sport for another 6 months, with a new training plan each month.",
        "Renewing early adds the 6 months on top of the days you have left, so you lose nothing.",
        "Open Sportlab, go to Train and tap Renew on your membership.",
      ],
      button: { label: `Renew ${input.discipline}`, url: SITE },
    }
  );
}

/** Sign-up confirmation and password reset, sent by Sportlab instead of Supabase's own mailer. */
export async function sendAuthEmail(input: {
  to: string;
  kind: "confirm" | "reset";
  link: string;
  name?: string;
}): Promise<void> {
  const hi = firstName(input.name);
  const email: Email =
    input.kind === "confirm"
      ? {
          to: input.to,
          subject: "Confirm your Sportlab account",
          heading: hi ? `One tap to finish, ${hi}` : "One tap to finish",
          paragraphs: [
            "Confirm your email to activate your Sportlab account. The button signs you straight in.",
            "The link works once and expires soon. If you did not sign up for Sportlab, you can ignore this email.",
          ],
          button: { label: "Confirm and open Sportlab", url: input.link },
        }
      : {
          to: input.to,
          subject: "Reset your Sportlab password",
          heading: "Set a new password",
          paragraphs: [
            "Tap the button to choose a new password for your Sportlab account.",
            "The link works once and expires soon. If you did not ask for this, ignore this email: your password stays the same.",
          ],
          button: { label: "Set a new password", url: input.link },
        };
  await deliver(email, `${input.kind}:${input.to}:${Date.now()}`);
}

/**
 * One-time update for people who signed up but never became members: the new
 * AED 50 / 6 months offer. Sent at most once per person (key offer-6m:<user>).
 */
export function sendSixMonthOfferEmail(input: { userId: string; email: string; name: string | null }): Promise<boolean> {
  const hi = firstName(input.name);
  return sendOnce(`offer-6m:${input.userId}`, "offer_6m", input.userId, {
    to: input.email,
    subject: "Every sport for AED 50 (6 months)",
    heading: hi ? `${hi}, every sport is now one payment` : "Every sport is now one payment",
    paragraphs: [
      "You signed up for Sportlab a while ago, so here is what changed.",
      "One payment of AED 50 now unlocks every sport (Boxing, Muay Thai, MMA, BJJ, Wrestling, CrossFit and Hyrox) for 6 months. You also get a new training plan every month and your weight and progress tracked. Nothing renews automatically.",
      "This is a one-time update: we will not send you more offers.",
    ],
    button: { label: "Unlock every sport", url: `${SITE}/?tab=train` },
  });
}
