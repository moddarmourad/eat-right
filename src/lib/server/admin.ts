import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Admin panel authentication.
 *
 * The password lives only in the ADMIN_PASSWORD environment variable on the server.
 * A successful login gets an HttpOnly cookie holding an expiry time signed with an
 * HMAC keyed by that password, so changing the password signs everyone out.
 */

const COOKIE = "sportlab_admin";
const SESSION_SECONDS = 12 * 60 * 60;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

const failures = new Map<string, { count: number; first: number }>();

function adminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  return value && value.length >= 8 ? value : null;
}

export function adminConfigured(): boolean {
  return adminPassword() !== null;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`sportlab-admin:${payload}`).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export function isLockedOut(request: Request): boolean {
  const entry = failures.get(clientKey(request));
  if (!entry) return false;
  if (Date.now() - entry.first > FAILURE_WINDOW_MS) {
    failures.delete(clientKey(request));
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(request: Request) {
  const key = clientKey(request);
  const entry = failures.get(key);
  if (!entry || Date.now() - entry.first > FAILURE_WINDOW_MS) {
    failures.set(key, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
  if (failures.size > 5000) failures.clear();
}

export function checkPassword(request: Request, attempt: string): boolean {
  const password = adminPassword();
  if (!password) return false;
  // Compare HMACs so the comparison takes the same time whatever the input length.
  const ok = safeEqual(sign(attempt, "compare"), sign(password, "compare"));
  if (ok) failures.delete(clientKey(request));
  else recordFailure(request);
  return ok;
}

function isSecure(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return proto === "https" || new URL(request.url).protocol === "https:";
}

export function setAdminCookie(response: Response, request: Request): Response {
  const password = adminPassword();
  if (!password) return response;
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = `${expires}.${sign(String(expires), password)}`;
  response.headers.append(
    "Set-Cookie",
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_SECONDS}${isSecure(request) ? "; Secure" : ""}`
  );
  return response;
}

export function clearAdminCookie(response: Response, request: Request): Response {
  response.headers.append(
    "Set-Cookie",
    `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isSecure(request) ? "; Secure" : ""}`
  );
  return response;
}

export function isAdmin(request: Request): boolean {
  const password = adminPassword();
  if (!password) return false;
  const cookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  if (!cookie) return false;
  const [expires, signature] = cookie.split(".");
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  if (Number(expires) < Date.now() / 1000) return false;
  return safeEqual(signature, sign(expires, password));
}
