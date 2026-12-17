import { isSameOriginRequest } from "@/lib/server/supabase";
import { saveCommunityFood, validNutrients, type Nutrients } from "@/lib/server/foods";

// At most 15 new products an hour from one address on this server instance.
const recent = new Map<string, number[]>();

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "";
}

function amount(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return Response.json({ error: "Request not allowed." }, { status: 403 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (times.length >= 15) return Response.json({ error: "Too many new products. Try again later." }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Send the product details as JSON." }, { status: 400 });
  }

  const barcode = clean(body.barcode, 14).replace(/\D/g, "");
  const name = clean(body.name, 80);
  const brand = clean(body.brand, 60);
  const servingGrams = amount(body.servingGrams);
  const perServing = body.basis === "serving";
  if (!/^\d{6,14}$/.test(barcode)) return Response.json({ error: "Enter a barcode of 6 to 14 digits." }, { status: 400 });
  if (name.length < 2) return Response.json({ error: "Enter the product name." }, { status: 400 });
  if (perServing && !(servingGrams && servingGrams > 0 && servingGrams <= 3000)) {
    return Response.json({ error: "Enter the serving size in grams." }, { status: 400 });
  }

  const factor = perServing ? 100 / (servingGrams as number) : 1;
  const raw = [amount(body.kcal), amount(body.protein), amount(body.carbs), amount(body.fat)];
  if (raw.some((v) => v === null)) return Response.json({ error: "Enter calories, protein, carbs and fat." }, { status: 400 });
  const [kcal, protein, carbs, fat] = raw.map((v) => (v as number) * factor);
  const per100g: Partial<Nutrients> = { kcal, protein, carbs, fat, fiber: null, sugar: null };
  if (!validNutrients(per100g)) {
    return Response.json(
      { error: "These numbers don't add up: check calories against protein, carbs and fat, and that you chose per 100 g or per serving correctly." },
      { status: 422 }
    );
  }

  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) recent.clear();

  try {
    const food = await saveCommunityFood({
      barcode,
      name,
      brand,
      per100g: { kcal: per100g.kcal!, protein, carbs, fat },
      serving: servingGrams ? { label: clean(body.servingLabel, 40) || "1 serving", grams: servingGrams } : null,
    });
    return Response.json({ food }, { status: 201 });
  } catch (error) {
    console.error("Could not save a community product.", error);
    return Response.json({ error: "Could not save the product right now. It is still added to your diary." }, { status: 503 });
  }
}
