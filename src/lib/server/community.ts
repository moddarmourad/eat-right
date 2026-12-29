/** Community: sport groups, a group chat with photos, and training sessions people can join. */
import { cleanText, REVIEW_SPORTS, shortName } from "@/lib/server/reviews";
import { supabaseAdminRequest, supabaseStoragePublicBase, supabaseStorageRequest } from "@/lib/server/supabase";

export const COMMUNITY_SPORTS = ["Boxing", "Muay Thai", "MMA", "BJJ", "Wrestling", "CrossFit", "Hyrox", "Weightlifting", "HIIT"].filter((s) =>
  REVIEW_SPORTS.includes(s)
);
export const BUCKET = "sportlab-community";
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTO_BYTES = 1_500_000;

export interface GroupRow {
  id: string; sport: string; name: string; city: string; description: string; created_by: string | null;
  official: boolean; hidden: boolean; member_count: number; last_activity_at: string; created_at: string;
}
export interface PostRow {
  id: string; group_id: string; user_id: string; display_name: string; body: string; photo_path: string | null;
  hidden: boolean; report_count: number; created_at: string;
}
export interface SessionRow {
  id: string; group_id: string; user_id: string; display_name: string; title: string; place: string; notes: string;
  starts_at: string; hidden: boolean; created_at: string;
}

export const q = encodeURIComponent;

/** Multi-line text: keep line breaks (max 4 in a row), strip control characters. */
export function cleanMultiline(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E]/g, " ")
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function hasLink(text: string): boolean {
  return /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|ae|co|xyz|link|app)\b/i.test(text);
}

export async function displayNameFor(userId: string): Promise<string> {
  const rows = await supabaseAdminRequest<{ full_name: string | null }[]>(
    `sportlab_accounts?select=full_name&user_id=eq.${q(userId)}&limit=1`
  );
  return shortName(rows[0]?.full_name ?? "") || "Sportlab member";
}

export function publicGroup(g: GroupRow) {
  return {
    id: g.id, sport: g.sport, name: g.name, city: g.city, description: g.description, official: g.official,
    members: g.member_count, lastActivity: g.last_activity_at,
  };
}

export function cleanGroupInput(body: Record<string, unknown>) {
  const sport = typeof body.sport === "string" && COMMUNITY_SPORTS.includes(body.sport) ? body.sport : "";
  const name = cleanText(body.name, 60);
  const city = cleanText(body.city, 40);
  const description = cleanText(body.description, 300);
  return { sport, name, city, description };
}

/** A JPEG data URL from the app (already resized, which also drops GPS and other metadata). */
export function decodePhoto(value: unknown): Buffer | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return "invalid";
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) return "invalid";
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.length < 200 || bytes.length > MAX_PHOTO_BYTES) return "invalid";
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return "invalid";
  return stripJpegMetadata(bytes);
}

/** Drop APP1..APP15 and COM segments (EXIF, GPS, XMP, comments) in case the browser kept any. */
function stripJpegMetadata(input: Buffer): Buffer {
  const out: Buffer[] = [input.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= input.length && input[i] === 0xff) {
    const marker = input[i + 1];
    if (marker === 0xda) break; // start of scan: the rest is image data
    const length = input.readUInt16BE(i + 2);
    const end = i + 2 + length;
    if (end > input.length) return input;
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) out.push(input.subarray(i, end));
    i = end;
  }
  out.push(input.subarray(i));
  return Buffer.concat(out);
}

export async function uploadPhoto(groupId: string, bytes: Buffer): Promise<string> {
  const path = `${groupId}/${crypto.randomUUID()}.jpg`;
  const response = await supabaseStorageRequest(`object/${BUCKET}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", "x-upsert": "false", "Cache-Control": "max-age=31536000" },
    body: new Uint8Array(bytes),
  });
  if (!response.ok) {
    console.error(`Community photo upload failed with status ${response.status}.`);
    throw new Error("Photo upload failed.");
  }
  return path;
}

export async function deletePhotos(paths: string[]): Promise<void> {
  if (!paths.length) return;
  const response = await supabaseStorageRequest(`object/${BUCKET}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!response.ok) console.error(`Community photo delete failed with status ${response.status}.`);
}

/** Short-lived links so only people who can open the group see its photos. */
export async function signPhotos(paths: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!paths.length) return result;
  const response = await supabaseStorageRequest(`object/sign/${BUCKET}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 3 * 3600, paths }),
  });
  if (!response.ok) {
    console.error(`Community photo signing failed with status ${response.status}.`);
    return result;
  }
  const rows = (await response.json()) as { path?: string; signedURL?: string; error?: string | null }[];
  const base = supabaseStoragePublicBase();
  for (const row of rows) {
    if (row.path && row.signedURL && !row.error) result.set(row.path, `${base}${row.signedURL}`);
  }
  return result;
}

export async function countSince(table: string, userId: string, sinceMs: number): Promise<number> {
  const since = new Date(Date.now() - sinceMs).toISOString();
  const rows = await supabaseAdminRequest<{ id: string }[]>(
    `${table}?select=id&user_id=eq.${q(userId)}&created_at=gt.${q(since)}&limit=100`
  );
  return rows.length;
}

export async function isMember(groupId: string, userId: string): Promise<boolean> {
  const rows = await supabaseAdminRequest<{ user_id: string }[]>(
    `sportlab_group_members?select=user_id&group_id=eq.${q(groupId)}&user_id=eq.${q(userId)}&limit=1`
  );
  return rows.length > 0;
}

export async function loadGroup(groupId: string): Promise<GroupRow | null> {
  if (!UUID.test(groupId)) return null;
  const rows = await supabaseAdminRequest<GroupRow[]>(`sportlab_groups?select=*&id=eq.${q(groupId)}&hidden=is.false&limit=1`);
  return rows[0] ?? null;
}

export async function touchGroup(groupId: string): Promise<void> {
  await supabaseAdminRequest<void>(`sportlab_groups?id=eq.${q(groupId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ last_activity_at: new Date().toISOString() }),
  });
}
