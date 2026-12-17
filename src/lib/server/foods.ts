/**
 * Worldwide food search.
 *
 * - USDA FoodData Central: generic and cooked foods and mixed dishes (needs USDA_API_KEY).
 * - Open Food Facts: branded and packaged products from every country, and barcodes.
 *
 * Everything is normalized to nutrients per 100 g plus a list of serving sizes in grams,
 * so the app can calculate macros for any amount.
 */

export interface Nutrients {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number | null;
  sugar: number | null;
}

export interface Serving {
  label: string;
  grams: number;
}

export interface Food {
  id: string;
  name: string;
  brand: string;
  source: "USDA" | "Open Food Facts";
  per100g: Nutrients;
  servings: Serving[];
}

import { matchBasics } from "@/lib/server/food-basics";

const USER_AGENT = "Sportlab/1.0 (https://eat-right.vercel.app)";
const TIMEOUT_MS = 8000;

const cache = new Map<string, { at: number; value: Food[] }>();
const CACHE_MS = 60 * 60 * 1000;
const CACHE_MAX = 400;

function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function num(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
}

function titleCase(text: string): string {
  const lower = text.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function validNutrients(n: Partial<Nutrients>): n is Nutrients {
  return (
    n.kcal != null && n.protein != null && n.carbs != null && n.fat != null &&
    n.kcal <= 950 && n.protein <= 100 && n.carbs <= 100 && n.fat <= 100
  );
}

function cleanServings(list: Serving[]): Serving[] {
  const seen = new Set<string>();
  const out: Serving[] = [];
  for (const s of list) {
    if (!(s.grams > 0 && s.grams <= 3000) || !s.label) continue;
    const key = `${s.label.toLowerCase()}|${round(s.grams, 0)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label: s.label.slice(0, 60), grams: round(s.grams, 1) });
    if (out.length >= 6) break;
  }
  return out;
}

// ---------- USDA FoodData Central ----------

interface UsdaNutrient { nutrientId?: number; value?: number; unitName?: string }
interface UsdaMeasure { disseminationText?: string; gramWeight?: number }
interface UsdaFood {
  fdcId: number;
  description: string;
  dataType?: string;
  brandName?: string;
  brandOwner?: string;
  foodNutrients?: UsdaNutrient[];
  foodMeasures?: UsdaMeasure[];
  servingSize?: number;
  servingSizeUnit?: string;
}

function usdaToFood(item: UsdaFood): Food | null {
  const byId = new Map<number, number>();
  for (const n of item.foodNutrients ?? []) {
    const v = num(n.value);
    if (n.nutrientId != null && v != null && !byId.has(n.nutrientId)) byId.set(n.nutrientId, v);
  }
  const kcalFromKj = byId.has(1062) ? byId.get(1062)! / 4.184 : null;
  const per100g: Partial<Nutrients> = {
    kcal: byId.get(1008) ?? byId.get(2047) ?? byId.get(2048) ?? kcalFromKj ?? undefined,
    protein: byId.get(1003),
    carbs: byId.get(1005) ?? byId.get(1050),
    fat: byId.get(1004) ?? byId.get(1085),
    fiber: byId.get(1079) ?? null,
    sugar: byId.get(2000) ?? byId.get(1063) ?? null,
  };
  if (!validNutrients(per100g)) return null;

  const servings: Serving[] = [];
  for (const m of item.foodMeasures ?? []) {
    const grams = num(m.gramWeight);
    const label = (m.disseminationText ?? "").trim();
    if (grams && label && !/quantity not specified/i.test(label)) servings.push({ label, grams });
  }
  const unit = (item.servingSizeUnit ?? "").toLowerCase();
  const size = num(item.servingSize);
  if (size && (unit === "g" || unit === "grm")) servings.push({ label: "1 serving", grams: size });

  return {
    id: `usda:${item.fdcId}`,
    name: titleCase(item.description),
    brand: item.brandName || item.brandOwner || "",
    source: "USDA",
    per100g: roundNutrients(per100g),
    servings: cleanServings(servings),
  };
}

async function searchUsda(query: string): Promise<Food[]> {
  const key = process.env.USDA_API_KEY;
  if (!key) return [];
  const params = new URLSearchParams({
    query,
    pageSize: "25",
    dataType: "Foundation,SR Legacy,Survey (FNDDS)",
  });
  const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${params}`, {
    headers: { "X-Api-Key": key, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) {
    console.error(`USDA food search failed with status ${response.status}.`);
    return [];
  }
  const data = (await response.json()) as { foods?: UsdaFood[] };
  return (data.foods ?? []).map(usdaToFood).filter((f): f is Food => f !== null);
}

// ---------- Open Food Facts ----------

interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  generic_name?: string;
  brands?: string | string[];
  nutriments?: Record<string, unknown>;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
}

const OFF_FIELDS = "code,product_name,product_name_en,generic_name,brands,nutriments,serving_size,serving_quantity,serving_quantity_unit";

function offBrand(brands: OffProduct["brands"]): string {
  const list = Array.isArray(brands) ? brands : typeof brands === "string" ? brands.split(",") : [];
  const first = list.map((b) => b.replace(/^[a-z]{2}:/i, "").trim()).find(Boolean) ?? "";
  return first.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function offToFood(p: OffProduct): Food | null {
  const name = (p.product_name || p.product_name_en || p.generic_name || "").trim();
  if (!p.code || !name) return null;
  const n = p.nutriments ?? {};
  const kj = num(n["energy-kj_100g"]) ?? num(n["energy_100g"]);
  const per100g: Partial<Nutrients> = {
    kcal: num(n["energy-kcal_100g"]) ?? (kj != null ? kj / 4.184 : undefined),
    protein: num(n["proteins_100g"]) ?? undefined,
    carbs: num(n["carbohydrates_100g"]) ?? undefined,
    fat: num(n["fat_100g"]) ?? undefined,
    fiber: num(n["fiber_100g"]),
    sugar: num(n["sugars_100g"]),
  };
  if (!validNutrients(per100g)) return null;

  const servings: Serving[] = [];
  const qty = num(p.serving_quantity);
  const unit = (p.serving_quantity_unit ?? "g").toLowerCase();
  if (qty && (unit === "g" || unit === "ml")) {
    servings.push({ label: (p.serving_size || "1 serving").trim(), grams: qty });
  }
  return {
    id: `off:${p.code}`,
    name: name.slice(0, 120),
    brand: offBrand(p.brands),
    source: "Open Food Facts",
    per100g: roundNutrients(per100g),
    servings: cleanServings(servings),
  };
}

async function searchOpenFoodFacts(query: string): Promise<Food[]> {
  const params = new URLSearchParams({ q: query, page_size: "30", fields: OFF_FIELDS });
  const response = await fetch(`https://search.openfoodfacts.org/search?${params}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!response.ok) {
    console.error(`Open Food Facts search failed with status ${response.status}.`);
    return [];
  }
  const data = (await response.json()) as { hits?: OffProduct[] };
  return (data.hits ?? []).map(offToFood).filter((f): f is Food => f !== null);
}

export async function lookupBarcode(code: string): Promise<Food | null> {
  const response = await fetch(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`,
    {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Open Food Facts product lookup failed with status ${response.status}.`);
  const data = (await response.json()) as { status?: number; product?: OffProduct };
  if (data.status !== 1 || !data.product) return null;
  return offToFood({ ...data.product, code });
}

function roundNutrients(n: Nutrients): Nutrients {
  return {
    kcal: round(n.kcal, 0),
    protein: round(n.protein),
    carbs: round(n.carbs),
    fat: round(n.fat),
    fiber: n.fiber == null ? null : round(n.fiber),
    sugar: n.sugar == null ? null : round(n.sugar),
  };
}

// Rank results so the closest names come first, generic foods before packaged ones on ties.
function score(food: Food, words: string[]): number {
  const name = food.name.toLowerCase();
  let s = 0;
  for (const w of words) {
    if (name.startsWith(w)) s += 4;
    else if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(name)) s += 3;
    else if (name.includes(w)) s += 1;
    else s -= 3;
  }
  if (food.source === "USDA") s += 1;
  if (!food.brand) s += 0.5;
  s -= Math.min(name.length, 80) / 80;
  return s;
}

export async function searchFoods(rawQuery: string): Promise<Food[]> {
  const query = rawQuery.trim().replace(/\s+/g, " ");
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const [usda, off] = await Promise.allSettled([searchUsda(query), searchOpenFoodFacts(query)]);
  const basics = matchBasics(query);
  const all = [
    ...(usda.status === "fulfilled" ? usda.value : []),
    ...(off.status === "fulfilled" ? off.value : []),
  ];
  if (usda.status === "rejected") console.error("USDA food search error.", usda.reason);
  if (off.status === "rejected") console.error("Open Food Facts search error.", off.reason);

  const seen = new Set<string>();
  const words = key.split(" ").filter(Boolean);
  const results = all
    .filter((f) => {
      const k = `${f.name.toLowerCase()}|${f.brand.toLowerCase()}|${f.per100g.kcal}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((f) => ({ f, s: score(f, words) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 40 - basics.length)
    .map(({ f }) => f);
  results.unshift(...basics);

  if (results.length) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), value: results });
  }
  return results;
}
