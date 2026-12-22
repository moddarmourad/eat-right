/** Member reviews: written by signed-in members, shown on the website only after the admin approves them. */

export interface ReviewRow {
  id: string; user_id: string; display_name: string; sport: string | null; rating: number;
  body: string; lang: "en" | "ar"; status: "pending" | "approved" | "hidden";
  created_at: string; updated_at: string; approved_at: string | null;
}

export const REVIEW_SPORTS = ["Weightlifting", "HIIT", "Muay Thai", "BJJ", "MMA", "Wrestling", "Boxing", "CrossFit", "Hyrox"];

const ARABIC = /[\u0600-\u06FF]/g;

/** Strip control characters and squeeze spaces, keeping line breaks out. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** "ar" when most letters are Arabic, so the site can show it right-to-left. */
export function detectLang(text: string): "en" | "ar" {
  const arabic = (text.match(ARABIC) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  return arabic > latin ? "ar" : "en";
}

/** First name plus last initial: "Omar Khalid" becomes "Omar K." */
export function shortName(fullName: string): string {
  const parts = cleanText(fullName, 60).split(" ").filter(Boolean);
  if (!parts.length) return "";
  const first = parts[0].slice(0, 20);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0]}.` : first;
}

export function publicReview(r: ReviewRow) {
  return { id: r.id, name: r.display_name, sport: r.sport ?? "", rating: r.rating, text: r.body, lang: r.lang, date: (r.approved_at ?? r.created_at).slice(0, 10) };
}
