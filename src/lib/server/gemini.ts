/**
 * Google Gemini (free key from Google AI Studio, no card needed).
 * Tries newer Flash models first and falls through on retired, busy or unreadable answers.
 */

const GEMINI_MODELS = [process.env.GEMINI_MODEL, "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3-flash"].filter(Boolean) as string[];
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

export interface GeminiContent { role: "user" | "model"; parts: Record<string, unknown>[] }

export async function geminiJSON<T>(key: string, options: {
  contents: GeminiContent[];
  schema: Record<string, unknown>;
  parse: (text: string) => T;
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<T> {
  let lastError: unknown = null;
  const tried = new Set<string>();
  let queue = [...new Set([geminiModel, ...GEMINI_MODELS].filter(Boolean) as string[])];
  let listed = false;
  while (queue.length) {
    const model = queue.shift()!;
    if (tried.has(model)) continue;
    tried.add(model);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 28000);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
          contents: options.contents,
          generationConfig: {
            temperature: options.temperature ?? 0.2,
            responseMimeType: "application/json",
            maxOutputTokens: options.maxOutputTokens ?? 6000,
            thinkingConfig: { thinkingLevel: "low" },
            responseSchema: options.schema,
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
      const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const text = (json.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? "").join("");
      let parsed: T;
      try {
        parsed = options.parse(text);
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
