/**
 * USDA FoodData Central search for the public food diary page (/food-diary).
 * Uses the server's USDA_API_KEY so visitors don't share the rate-limited DEMO_KEY,
 * and returns only the fields the page needs. Results are cached on the CDN.
 */

interface UsdaNutrient {
  nutrientId?: number;
  nutrientNumber?: string;
  unitName?: string;
  value?: number;
}

interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  foodCategory?: string;
  brandName?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  householdServingFullText?: string;
  foodNutrients?: UsdaNutrient[];
}

// Energy (kcal and kJ), protein, fat, carbs: everything else is dropped.
const KEEP = new Set([1008, 2047, 2048, 1062, 1003, 1004, 1005, 1050, 1085]);

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 80) {
    return Response.json({ error: "Search for 2 to 80 characters." }, { status: 400 });
  }
  const key = process.env.USDA_API_KEY;
  if (!key) return Response.json({ error: "USDA search is not configured." }, { status: 503 });

  const params = new URLSearchParams({
    query,
    pageSize: "10",
    dataType: "Foundation,SR Legacy,Survey (FNDDS)",
  });
  try {
    const response = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${params}`, {
      headers: { "X-Api-Key": key, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) {
      console.error(`USDA diary search failed with status ${response.status}.`);
      return Response.json({ error: "USDA search is unavailable. Try again shortly." }, { status: 503 });
    }
    const data = (await response.json()) as { foods?: UsdaFood[] };
    const foods = (data.foods ?? []).map((f) => ({
      fdcId: f.fdcId,
      description: f.description,
      dataType: f.dataType,
      foodCategory: f.foodCategory,
      brandName: f.brandName,
      brandOwner: f.brandOwner,
      servingSize: f.servingSize,
      servingSizeUnit: f.servingSizeUnit,
      householdServingFullText: f.householdServingFullText,
      foodNutrients: (f.foodNutrients ?? [])
        .filter((n) => n.nutrientId !== undefined && KEEP.has(n.nutrientId))
        .map((n) => ({ nutrientId: n.nutrientId, nutrientNumber: n.nutrientNumber, unitName: n.unitName, value: n.value })),
    }));
    return Response.json(
      { foods },
      {
        headers: {
          "Cache-Control": foods.length
            ? "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800"
            : "no-store",
        },
      }
    );
  } catch (error) {
    console.error("USDA diary search failed.", error);
    return Response.json({ error: "USDA search is unavailable. Try again shortly." }, { status: 503 });
  }
}
