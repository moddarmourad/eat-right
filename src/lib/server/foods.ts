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
  source: "USDA" | "Open Food Facts" | "Sportlab" | "Community";
  per100g: Nutrients;
  servings: Serving[];
}

import { matchBasics } from "@/lib/server/food-basics";
import { supabaseAdminRequest } from "@/lib/server/supabase";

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

/**
 * Accuracy check. Calories must agree with the macros (4 kcal/g protein and carbs, 9 kcal/g fat)
 * and the macros cannot weigh more than the food. Missing calories are filled in from the macros.
 * Alcohol (7 kcal/g) can push calories above the macros; sugar alcohols and fibre can pull them below.
 */
export function validNutrients(
  n: Partial<Nutrients>,
  extra: { alcohol?: number | null; polyols?: number | null } = {}
): n is Nutrients {
  if (n.protein == null || n.carbs == null || n.fat == null) return false;
  if (n.protein > 100 || n.carbs > 100 || n.fat > 100) return false;
  if (n.protein + n.carbs + n.fat > 102) return false;
  const fromMacros = 4 * (n.protein + n.carbs) + 9 * n.fat;
  if (n.kcal == null) n.kcal = fromMacros;
  if (n.kcal > 950) return false;
  const alcohol = extra.alcohol ?? 0;
  const polyols = extra.polyols ?? 0;
  const high = fromMacros * 1.3 + 20 + alcohol * 7;
  const low = fromMacros * 0.7 - 20 - polyols * 2.4 - (n.fiber ?? 0) * 2;
  return n.kcal <= high && n.kcal >= low;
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
  gtinUpc?: string;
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

/**
 * USDA food search as a JSON POST. The GET form rejected the "Survey (FNDDS)" data type
 * filter with 400 once it was URL-encoded, which silently emptied every USDA result.
 */
export function usdaSearchRequest(
  key: string,
  body: { query: string; pageSize: number; dataType: string[] }
): Promise<Response> {
  return fetch("https://api.nal.usda.gov/fdc/v1/foods/search", {
    method: "POST",
    headers: { "X-Api-Key": key, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
}

async function searchUsda(query: string): Promise<Food[]> {
  const key = process.env.USDA_API_KEY;
  if (!key) return [];
  const response = await usdaSearchRequest(key, {
    query,
    pageSize: 25,
    dataType: ["Foundation", "SR Legacy", "Survey (FNDDS)"],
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
  product_name_ar?: string;
  product_name_fr?: string;
  generic_name?: string;
  brands?: string | string[];
  nutriments?: Record<string, unknown>;
  serving_size?: string;
  serving_quantity?: number | string;
  serving_quantity_unit?: string;
  unique_scans_n?: number;
}

const OFF_FIELDS = "code,product_name,product_name_en,product_name_ar,product_name_fr,generic_name,brands,nutriments,serving_size,serving_quantity,serving_quantity_unit,unique_scans_n";

// How many people scanned each product: popular products tend to have checked, complete labels.
const popularity = new Map<string, number>();

function offBrand(brands: OffProduct["brands"]): string {
  const list = Array.isArray(brands) ? brands : typeof brands === "string" ? brands.split(",") : [];
  const first = list.map((b) => b.replace(/^[a-z]{2}:/i, "").trim()).find(Boolean) ?? "";
  return first.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function offToFood(p: OffProduct): Food | null {
  const name = (p.product_name_en || p.product_name || p.product_name_fr || p.product_name_ar || p.generic_name || "").trim();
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
  if (!validNutrients(per100g, { alcohol: num(n["alcohol_100g"]), polyols: num(n["polyols_100g"]) })) return null;
  const scans = num(p.unique_scans_n);
  if (scans) {
    if (popularity.size > 20000) popularity.clear();
    popularity.set(`off:${p.code}`, scans);
  }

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

/** The same product can be printed as UPC-A (12 digits), EAN-13 (13) or GTIN-14; try each form. */
export function barcodeVariants(code: string): string[] {
  const digits = code.replace(/\D/g, "");
  const core = digits.replace(/^0+/, "");
  const out = new Set<string>([digits]);
  if (core.length >= 6) {
    out.add(core);
    for (const len of [8, 12, 13, 14]) if (core.length <= len) out.add(core.padStart(len, "0"));
  }
  return [...out].filter((c) => c.length >= 6 && c.length <= 14);
}

async function offProduct(code: string): Promise<Food | null> {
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

async function usdaBranded(variants: string[]): Promise<Food | null> {
  const key = process.env.USDA_API_KEY;
  if (!key) return null;
  const response = await usdaSearchRequest(key, { query: variants[0], dataType: ["Branded"], pageSize: 10 });
  if (!response.ok) return null;
  const data = (await response.json()) as { foods?: UsdaFood[] };
  const wanted = new Set(variants.map((v) => v.replace(/^0+/, "")));
  const match = (data.foods ?? []).find((f) => f.gtinUpc && wanted.has(f.gtinUpc.replace(/^0+/, "")));
  return match ? usdaToFood(match) : null;
}

interface CustomRow {
  barcode: string; name: string; brand: string; kcal: number; protein: number; carbs: number; fat: number;
  serving_label: string | null; serving_g: number | null;
}

function communityRowToFood(row: CustomRow): Food {
  return {
    id: `community:${row.barcode}`,
    name: row.name,
    brand: row.brand,
    source: "Community",
    per100g: roundNutrients({ kcal: Number(row.kcal), protein: Number(row.protein), carbs: Number(row.carbs), fat: Number(row.fat), fiber: null, sugar: null }),
    servings: row.serving_g ? [{ label: row.serving_label || "1 serving", grams: Number(row.serving_g) }] : [],
  };
}

/** Products typed in by Sportlab users, found by words in their name or brand. */
async function searchCommunity(words: string[]): Promise<Food[]> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  const safe = words.map((w) => w.replace(/[^a-z0-9\u0600-\u06ff]/gi, "")).filter((w) => w.length >= 2).slice(0, 4);
  if (!safe.length) return [];
  const filter = safe.map((w) => `or(name.ilike.*${w}*,brand.ilike.*${w}*)`).join(",");
  const rows = await supabaseAdminRequest<CustomRow[]>(
    `sportlab_custom_foods?select=barcode,name,brand,kcal,protein,carbs,fat,serving_label,serving_g&and=(${encodeURIComponent(filter)})&limit=15`
  );
  return rows.map(communityRowToFood);
}

async function communityFood(variants: string[]): Promise<Food | null> {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const list = variants.map((v) => `"${v}"`).join(",");
  const rows = await supabaseAdminRequest<CustomRow[]>(
    `sportlab_custom_foods?select=barcode,name,brand,kcal,protein,carbs,fat,serving_label,serving_g&barcode=in.(${list})&limit=1`
  );
  return rows[0] ? communityRowToFood(rows[0]) : null;
}

/** Open Food Facts first (any barcode form), then USDA branded foods, then products added by Sportlab users. */
export async function lookupBarcode(code: string): Promise<Food | null> {
  const variants = barcodeVariants(code);
  const off = await Promise.allSettled(variants.slice(0, 4).map(offProduct));
  for (const result of off) if (result.status === "fulfilled" && result.value) return result.value;
  const failures = off.filter((r) => r.status === "rejected").length;

  const [usda, community] = await Promise.allSettled([usdaBranded(variants), communityFood(variants)]);
  if (usda.status === "fulfilled" && usda.value) return usda.value;
  if (community.status === "fulfilled" && community.value) return community.value;
  if (community.status === "rejected") console.error("Community food lookup failed.", community.reason);
  if (failures === Math.min(variants.length, 4)) throw new Error("Open Food Facts is unavailable.");
  return null;
}

export interface CustomFoodInput {
  barcode: string; name: string; brand: string;
  per100g: { kcal: number; protein: number; carbs: number; fat: number };
  serving: { label: string; grams: number } | null;
}

/** Saves a product typed from its nutrition label so the next person who scans it finds it. */
export async function saveCommunityFood(input: CustomFoodInput): Promise<Food> {
  const row = {
    barcode: input.barcode,
    name: input.name,
    brand: input.brand,
    kcal: round(input.per100g.kcal, 0),
    protein: round(input.per100g.protein),
    carbs: round(input.per100g.carbs),
    fat: round(input.per100g.fat),
    serving_label: input.serving?.label ?? null,
    serving_g: input.serving?.grams ?? null,
  };
  await supabaseAdminRequest<unknown>("sportlab_custom_foods?on_conflict=barcode", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify(row),
  });
  return (await communityFood([input.barcode])) ?? {
    id: `community:${input.barcode}`, name: row.name, brand: row.brand, source: "Community",
    per100g: { kcal: row.kcal, protein: row.protein, carbs: row.carbs, fat: row.fat, fiber: null, sugar: null },
    servings: row.serving_g ? [{ label: row.serving_label || "1 serving", grams: row.serving_g }] : [],
  };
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
  const scans = popularity.get(food.id);
  if (scans) s += Math.min(Math.log10(scans + 1), 3) * 0.35;
  if (!food.brand) s += 0.5;
  s -= Math.min(name.length, 80) / 80;
  return s;
}

export async function searchFoods(rawQuery: string): Promise<Food[]> {
  const query = rawQuery.trim().replace(/\s+/g, " ");
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const words = key.split(" ").filter(Boolean);
  const [usda, off, community] = await Promise.allSettled([
    searchUsda(query),
    searchOpenFoodFacts(query),
    searchCommunity(words),
  ]);
  const basics = matchBasics(query);
  const all = [
    ...(community.status === "fulfilled" ? community.value : []),
    ...(usda.status === "fulfilled" ? usda.value : []),
    ...(off.status === "fulfilled" ? off.value : []),
  ];
  if (usda.status === "rejected") console.error("USDA food search error.", usda.reason);
  if (off.status === "rejected") console.error("Open Food Facts search error.", off.reason);
  if (community.status === "rejected") console.error("Community food search error.", community.reason);

  // Few hits for a brand + product search (often local brands typed differently on labels):
  // search the longest words on their own too and let the ranking sort it out.
  if (words.length > 1 && all.length + basics.length < 8) {
    const extra = [...new Set(words)].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length).slice(0, 2);
    const more = await Promise.allSettled(extra.map(searchOpenFoodFacts));
    for (const r of more) if (r.status === "fulfilled") all.push(...r.value);
  }

  const seen = new Set<string>();
  const results = all
    .filter((f) => {
      const k = `${f.name.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim()}|${f.per100g.kcal}|${f.per100g.protein}`;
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
