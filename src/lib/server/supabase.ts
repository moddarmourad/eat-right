export interface SupabaseUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
}

export interface SupabaseSession {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
}

const ACCESS_COOKIE = "sportlab_access";
const REFRESH_COOKIE = "sportlab_refresh";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function supabaseUrl(): string {
  const value = requiredEnv("SUPABASE_URL").replace(/\/+$/, "");
  const parsed = new URL(value);
  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && parsed.hostname === "localhost")
  ) {
    throw new Error("SUPABASE_URL must use HTTPS outside localhost.");
  }
  return value;
}

export function getSupabaseAuthConfig() {
  return {
    url: supabaseUrl(),
    anonKey: requiredEnv("SUPABASE_ANON_KEY"),
  };
}

function getServiceRoleKey(): string {
  return requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
}

export async function supabaseAuthRequest(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const { url, anonKey } = getSupabaseAuthConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", anonKey);
  headers.set("Content-Type", "application/json");
  return fetch(`${url}/auth/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

/** Supabase Auth admin endpoints (service role), e.g. admin/generate_link. Server only. */
export async function supabaseAuthAdminRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const url = supabaseUrl();
  const serviceRoleKey = getServiceRoleKey();
  const headers = new Headers(init.headers);
  headers.set("apikey", serviceRoleKey);
  if (serviceRoleKey.startsWith("eyJ")) headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  headers.set("Content-Type", "application/json");
  return fetch(`${url}/auth/v1/${path}`, { ...init, headers, cache: "no-store" });
}

export async function supabaseAdminRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const url = supabaseUrl();
  const serviceRoleKey = getServiceRoleKey();
  const headers = new Headers(init.headers);
  headers.set("apikey", serviceRoleKey);
  // Legacy service_role keys are JWTs and go in both headers. New sb_secret_ keys belong only in
  // apikey: Supabase's gateway swaps them for a service-role token itself.
  if (serviceRoleKey.startsWith("eyJ")) headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  if (init.body) headers.set("Content-Type", "application/json");

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    console.error(`Supabase database request failed with status ${response.status}.`);
    throw new Error("Supabase database request failed.");
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function getSupabaseUser(
  accessToken: string
): Promise<SupabaseUser | null> {
  const { url, anonKey } = getSupabaseAuthConfig();
  const response = await fetch(`${url}/auth/v1/user`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
    },
    cache: "no-store",
  });
  if (response.status === 401) return null;
  if (!response.ok) {
    console.error(`Supabase user verification failed with status ${response.status}.`);
    throw new Error("Supabase user verification failed.");
  }
  return (await response.json()) as SupabaseUser;
}

function readCookie(request: Request, name: string): string | null {
  const cookies = request.headers.get("cookie");
  if (!cookies) return null;

  const entry = cookies
    .split(";")
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(`${name}=`));
  if (!entry) return null;

  try {
    return decodeURIComponent(entry.slice(name.length + 1));
  } catch {
    return null;
  }
}

export function readSessionTokens(request: Request) {
  return {
    accessToken: readCookie(request, ACCESS_COOKIE),
    refreshToken: readCookie(request, REFRESH_COOKIE),
  };
}

export async function getAuthenticatedUser(
  request: Request
): Promise<SupabaseUser | null> {
  const { accessToken } = readSessionTokens(request);
  return accessToken ? getSupabaseUser(accessToken) : null;
}

export function setSessionCookies(
  response: Response,
  session: SupabaseSession,
  request: Request
): Response {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  const accessMaxAge = Math.max(60, Math.min(session.expires_in ?? 3600, 86400));
  response.headers.append(
    "Set-Cookie",
    `${ACCESS_COOKIE}=${encodeURIComponent(session.access_token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${accessMaxAge}${secure}`
  );
  response.headers.append(
    "Set-Cookie",
    `${REFRESH_COOKIE}=${encodeURIComponent(session.refresh_token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
  );
  return response;
}

export function clearSessionCookies(response: Response, request: Request): Response {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  response.headers.append(
    "Set-Cookie",
    `${ACCESS_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  );
  response.headers.append(
    "Set-Cookie",
    `${REFRESH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  );
  return response;
}

export function getRequestOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const protocol = forwardedProto
    ? `${forwardedProto}:`
    : requestUrl.protocol;
  const host = forwardedHost ?? request.headers.get("host") ?? requestUrl.host;
  return new URL(`${protocol}//${host}`).origin;
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === getRequestOrigin(request);
  } catch {
    return false;
  }
}

function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return forwardedProto === "https" || new URL(request.url).protocol === "https:";
}

export function publicUser(user: SupabaseUser) {
  const name = user.user_metadata?.full_name;
  return {
    id: user.id,
    email: user.email ?? "",
    name: typeof name === "string" ? name : "",
  };
}

/** Supabase Storage with the service role (server only), e.g. object/<bucket>/<path>. */
export async function supabaseStorageRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const url = supabaseUrl();
  const serviceRoleKey = getServiceRoleKey();
  const headers = new Headers(init.headers);
  headers.set("apikey", serviceRoleKey);
  if (serviceRoleKey.startsWith("eyJ")) headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  return fetch(`${url}/storage/v1/${path}`, { ...init, headers, cache: "no-store" });
}

export function supabaseStoragePublicBase(): string {
  return `${supabaseUrl()}/storage/v1`;
}
