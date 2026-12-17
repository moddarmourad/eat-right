import { lookupBarcode } from "@/lib/server/foods";

export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code")?.trim() ?? "";
  if (!/^\d{6,14}$/.test(code)) {
    return Response.json({ error: "Enter a barcode of 6 to 14 digits." }, { status: 400 });
  }
  try {
    const food = await lookupBarcode(code);
    if (!food) return Response.json({ error: "No nutrition data found for this barcode." }, { status: 404 });
    return Response.json(
      { food },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=604800" } }
    );
  } catch (error) {
    console.error("Barcode lookup failed.", error);
    return Response.json({ error: "Barcode lookup is unavailable. Try again shortly." }, { status: 503 });
  }
}
