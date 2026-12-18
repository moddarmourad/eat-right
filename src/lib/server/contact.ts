/** Member contact details (name and phone) that members give once after signing in. */

/** Normalise a phone number to E.164. UAE numbers may be typed locally (05X..., 5X...). */
export function normalisePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let digits = raw.replace(/[\s\-().]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (/^0\d{8,9}$/.test(digits)) digits = `+971${digits.slice(1)}`; // 050 123 4567, 04 123 4567
  else if (/^5\d{8}$/.test(digits)) digits = `+971${digits}`; // 50 123 4567
  if (!/^\+[1-9]\d{7,14}$/.test(digits)) return null;
  if (digits.startsWith("+971") && !/^\+971(5\d{8}|[2-9]\d{7})$/.test(digits)) return null;
  return digits;
}

export function normaliseName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > 80) return null;
  if (/[<>]/.test(name)) return null;
  return name;
}
