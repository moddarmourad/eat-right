import { searchFoods, type Food, type Nutrients } from "@/lib/server/foods";

/**
 * Meal scan: a vision model (Google Gemini with GEMINI_API_KEY, else Vercel AI Gateway) lists every food it can see on the plate with an estimated
 * portion, then each item is matched against Sportlab's own food database (USDA, Open Food
 * Facts, Sportlab basics, community foods). Items the database cannot match keep the
 * model's own per-100 g estimate and are marked as an estimate.
 */

const MODEL = process.env.MEAL_SCAN_MODEL || "anthropic/claude-sonnet-5.5"; // used only with AI_GATEWAY_API_KEY
const GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions";

export const FOOD_TYPES = [
  "protein", "grain", "vegetable", "fruit", "dairy", "fat", "sauce", "drink", "dessert", "mixed dish", "snack", "other",
] as const;

export interface SeenItem {
  name: string;
  type: (typeof FOOD_TYPES)[number];
  grams: number;
  portion: string;
  confidence: number;
  partlyHidden: boolean;
  search: string;
  alternatives: string[];
  text: string;
  estimate: Pick<Nutrients, "kcal" | "protein" | "carbs" | "fat">;
}

export interface ScannedItem extends SeenItem {
  match: Food | null;
  candidates: Food[];
}

const PROMPT = `You are the Meal Scan of a nutrition app. Look at the photo and list EVERY food and drink you can see, including small or partly hidden items: sauces, dressings, dips, cooking oil or butter visible on the food, garnishes, bread, drinks, and anything in the background that is clearly part of this meal. Read any visible text (brand names, labels, menus) and use it.

For a mixed dish where the parts are visible and separable (e.g. rice, grilled chicken, salad), list the parts separately. For a dish that is one thing (e.g. a burger, shawarma wrap, lasagna, soup), list it as one item.

Estimate each portion in grams from visual cues (plate ≈ 26 cm, fork, hand, can, cup). Be realistic, not conservative.

Reply with JSON only, no prose, in exactly this shape:
{"items":[{"name":"Grilled chicken breast","type":"protein","grams":150,"portion":"1 palm-size breast","confidence":0.9,"partlyHidden":false,"search":"chicken breast grilled","alternatives":["grilled chicken thigh","turkey breast"],"text":"","estimate":{"kcal":165,"protein":31,"carbs":0,"fat":3.6}}],"notes":""}

Rules:
- type is one of: ${FOOD_TYPES.join(", ")}.
- search is a short generic English query a food database understands (2-4 words, cooked state if relevant). Include the brand if you can read it.
- alternatives: 1-3 other things it could be, most likely first.
- text: any text you read on that item's packaging, else "".
- estimate: your best per 100 g values for this exact item.
- confidence 0-1 for the identification.
- If the photo has no food, reply {"items":[],"notes":"No food found"}.`;

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

export function parseSeen(raw: string): { items: SeenItem[]; notes: string } {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("The model did not return JSON.");
  const body = raw.slice(start, end + 1);
  let data: { items?: unknown[]; notes?: unknown };
  try {
    data = JSON.parse(body);
  } catch {
    // Repair the usual small slips: trailing commas, comments, single-quoted keys.
    const repaired = body
      .replace(/\/\/[^\n"]*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/([{,]\s*)'([^'"]+)'\s*:/g, '$1"$2":');
    data = JSON.parse(repaired);
  }
  const items = (Array.isArray(data.items) ? data.items : []).slice(0, 20).flatMap((value): SeenItem[] => {
    const item = (value ?? {}) as Record<string, unknown>;
    const name = cleanText(item.name, 80);
    if (!name) return [];
    const est = (item.estimate ?? {}) as Record<string, unknown>;
    const type = FOOD_TYPES.includes(item.type as SeenItem["type"]) ? (item.type as SeenItem["type"]) : "other";
    return [{
      name,
      type,
      grams: Math.round(clampNumber(item.grams, 1, 2000, 100)),
      portion: cleanText(item.portion, 60),
      confidence: clampNumber(item.confidence, 0, 1, 0.5),
      partlyHidden: item.partlyHidden === true,
      search: cleanText(item.search, 60) || name,
      alternatives: (Array.isArray(item.alternatives) ? item.alternatives : []).map((a) => cleanText(a, 60)).filter(Boolean).slice(0, 3),
      text: cleanText(item.text, 120),
      estimate: {
        kcal: clampNumber(est.kcal, 0, 900, 0),
        protein: clampNumber(est.protein, 0, 100, 0),
        carbs: clampNumber(est.carbs, 0, 100, 0),
        fat: clampNumber(est.fat, 0, 100, 0),
      },
    }];
  });
  return { items, notes: cleanText(data.notes, 200) };
}

const GEMINI_MODELS = [process.env.GEMINI_MODEL, "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3-flash"].filter(Boolean) as string[];
const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          type: { type: "STRING", enum: [...FOOD_TYPES] },
          grams: { type: "NUMBER" },
          portion: { type: "STRING" },
          confidence: { type: "NUMBER" },
          partlyHidden: { type: "BOOLEAN" },
          search: { type: "STRING" },
          alternatives: { type: "ARRAY", items: { type: "STRING" } },
          text: { type: "STRING" },
          estimate: {
            type: "OBJECT",
            properties: { kcal: { type: "NUMBER" }, protein: { type: "NUMBER" }, carbs: { type: "NUMBER" }, fat: { type: "NUMBER" } },
            required: ["kcal", "protein", "carbs", "fat"],
          },
        },
        required: ["name", "type", "grams", "search", "estimate"],
      },
    },
    notes: { type: "STRING" },
  },
  required: ["items"],
};
let geminiModel: string | null = null; // the model that answered last, tried first next time

/** Newest Flash models this key may use, from Google's own list. */
async function listGeminiFlash(key: string): Promise<string[]> {
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key },
      cache: "no-store",
    });
    if (!response.ok) return [];
    const data = (await response.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    return (data.models ?? [])
      .filter((m) => m.name && /flash/.test(m.name) && !/image|tts|audio|live|embedding/.test(m.name) && (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m) => m.name!.replace(/^models\//, ""))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

/** Google Gemini (free key from Google AI Studio, no card needed). Tries newer models first. */
async function lookWithGemini(imageDataUrl: string, key: string): Promise<{ items: SeenItem[]; notes: string }> {
  const [, mime, data] = imageDataUrl.match(/^data:(image\/[a-z]+);base64,(.+)$/) ?? [];
  if (!mime || !data) throw new Error("Unsupported image.");
  let lastError: unknown = null;
  const tried = new Set<string>();
  let queue = [...new Set([geminiModel, ...GEMINI_MODELS].filter(Boolean) as string[])];
  let listed = false;
  while (queue.length) {
    const model = queue.shift()!;
    if (tried.has(model)) continue;
    tried.add(model);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data } }, { text: PROMPT }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
            maxOutputTokens: 6000,
            thinkingConfig: { thinkingLevel: "low" },
            responseSchema: GEMINI_SCHEMA,
          },
        }),
        signal: controller.signal,
        cache: "no-store",
      });
      if (response.status === 404 || response.status === 400) {
        const detail = await response.text().catch(() => "");
        lastError = new Error(`Gemini model ${model} answered ${response.status}: ${detail.slice(0, 300)}`);
        if (!queue.length && !listed) {
          listed = true;
          queue = (await listGeminiFlash(key)).filter((m) => !tried.has(m)).slice(0, 4);
        }
        continue; // model not available on this key: try the next one
      }
      if (response.status === 429 || response.status >= 500) {
        // Busy or over quota: the next model usually answers.
        const detail = await response.text().catch(() => "");
        lastError = new Error(`Gemini model ${model} answered ${response.status}: ${detail.slice(0, 200)}`);
        continue;
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`Gemini answered ${response.status}: ${detail.slice(0, 300)}`);
      }
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
      let parsed: { items: SeenItem[]; notes: string };
      try {
        parsed = parseSeen(text);
      } catch (error) {
        lastError = error;
        continue; // unreadable answer: ask the next model
      }
      geminiModel = model;
      return parsed;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        lastError = new Error(`Gemini model ${model} took too long.`);
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error("No Gemini model answered.");
}

async function lookAtPhoto(imageDataUrl: string): Promise<{ items: SeenItem[]; notes: string }> {
  const gemini = process.env.GEMINI_API_KEY;
  if (gemini) return lookWithGemini(imageDataUrl, gemini);
  const key = process.env.AI_GATEWAY_API_KEY;
  if (!key) throw new Error("No vision key is set (GEMINI_API_KEY or AI_GATEWAY_API_KEY).");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(GATEWAY, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 3000,
        temperature: 0.2,
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: imageDataUrl } },
            { type: "text", text: PROMPT },
          ],
        }],
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`AI Gateway answered ${response.status}.`);
    const data = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data.choices?.[0]?.message?.content;
    const text = typeof content === "string"
      ? content
      : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";
    return parseSeen(text);
  } finally {
    clearTimeout(timer);
  }
}

const STOP = new Set(["and", "with", "the", "of", "in", "a", "raw", "cooked", "fresh", "style", "plain"]);
function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w));
}

/**
 * Pick the best database row: it must share a real word with what was seen, and among those,
 * verified sources (USDA, Sportlab) whose calories agree with the model's estimate win.
 */
export function pickMatch(candidates: Food[], item: SeenItem): Food | null {
  const seen = new Set([...words(item.name), ...words(item.search)]);
  const pool = candidates.slice(0, 8);
  // Reference calories: the model's estimate blended with the median of same-named database rows,
  // so one odd row or one off estimate cannot decide alone.
  const named = pool.filter((food) => words(`${food.name} ${food.brand}`).some((w) => seen.has(w)) && food.per100g.kcal > 0)
    .map((food) => food.per100g.kcal).sort((a, b) => a - b);
  const median = named.length ? named[Math.floor(named.length / 2)] : 0;
  const est = item.estimate.kcal > 0 && median > 0 ? (item.estimate.kcal + median) / 2 : item.estimate.kcal || median;
  const main = new Set(words(item.name)); // the food's own name counts more than search details
  const scored = pool.map((food, rank) => {
    const name = words(`${food.name} ${food.brand}`);
    const overlap = name.filter((w) => seen.has(w)).length + name.filter((w) => main.has(w)).length;
    const kcal = food.per100g.kcal;
    // A 0 kcal row (e.g. a "zero sugar" drink) against a real estimate is as far off as it gets.
    const off = est > 0 ? Math.abs(kcal - est) / Math.max(est, 40) : 0;
    const verified = food.source === "USDA" || food.source === "Sportlab";
    const score = overlap * 2 + (verified ? 1.5 : 0) - Math.min(off, 2) * 2.5 - rank * 0.25 - (name.length > 8 ? 0.5 : 0);
    return { food, overlap, off, score };
  });
  // Most of the food's own name must appear: "Garlic sauce" is not "Garlic hummus".
  const need = Math.min(2, main.size);
  const hitsMain = (food: Food) => new Set(words(`${food.name} ${food.brand}`).filter((w) => main.has(w))).size >= need;
  let usable = scored.filter((row) => row.overlap > 0 && row.off <= 0.6);
  if (main.size) usable = usable.filter((row) => hitsMain(row.food)); // never e.g. "Tomato sauce" for a salad
  if (!usable.length) return null; // nothing trustworthy: keep the photo estimate
  usable.sort((a, b) => b.score - a.score);
  return usable[0].food;
}

async function search(query: string): Promise<Food[]> {
  try {
    return (await Promise.race([
      searchFoods(query),
      new Promise<Food[]>((_, reject) => setTimeout(() => reject(new Error("Food search timed out.")), 9000)),
    ])).slice(0, 8);
  } catch (error) {
    console.error("Meal scan could not search a food.", error);
    return [];
  }
}

async function matchItem(item: SeenItem): Promise<ScannedItem> {
  let candidates = await search(item.search);
  let match = pickMatch(candidates, item);
  if (!match && item.name.toLowerCase() !== item.search.toLowerCase()) {
    // The detailed query missed: try the plain name before falling back to the photo estimate.
    const more = await search(item.name);
    candidates = [...more, ...candidates.filter((c) => !more.some((m) => m.id === c.id))].slice(0, 8);
    match = pickMatch(candidates, item);
  }
  const rest = candidates.filter((food) => food !== match).slice(0, 5);
  return { ...item, match, candidates: match ? [match, ...rest] : rest };
}

export async function scanMeal(imageDataUrl: string): Promise<{ items: ScannedItem[]; notes: string }> {
  const seen = await lookAtPhoto(imageDataUrl);
  const items = await Promise.all(seen.items.map(matchItem));
  return { items, notes: seen.notes };
}
