export interface ZiinaPaymentIntent {
  id: string;
  amount: number;
  currency_code: string;
  status: string;
  embedded_url?: string;
}

export async function getZiinaPaymentIntent(
  intentId: string
): Promise<ZiinaPaymentIntent> {
  const apiKey = process.env.ZIINA_API_KEY;
  if (!apiKey) throw new Error("Missing required environment variable: ZIINA_API_KEY");

  const response = await fetch(
    `https://api-v2.ziina.com/api/payment_intent/${encodeURIComponent(intentId)}`,
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
    }
  );
  if (!response.ok) {
    console.error(`Ziina payment verification failed with status ${response.status}.`);
    throw new Error("Ziina payment verification failed.");
  }
  return (await response.json()) as ZiinaPaymentIntent;
}
