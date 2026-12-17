import { searchFoods } from "@/lib/server/foods";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 80) {
    return Response.json({ error: "Search for 2 to 80 characters." }, { status: 400 });
  }
  try {
    const foods = await searchFoods(query);
    return Response.json(
      { foods },
      {
        headers: {
          // Let Vercel's CDN reuse results for the same search for a day.
          "Cache-Control": foods.length
            ? "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800"
            : "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Food search failed.", error);
    return Response.json({ error: "Food search is unavailable. Try again shortly." }, { status: 503 });
  }
}
