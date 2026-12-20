/**
 * The app owner's accounts skip daily usage limits (AI coach, Meal scan).
 * The addresses live only in the OWNER_EMAILS environment variable (comma-separated), never in code.
 */
export function isOwner(user: { email?: string | null } | null | undefined): boolean {
  const email = user?.email?.trim().toLowerCase();
  if (!email) return false;
  const owners = (process.env.OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return owners.includes(email);
}
