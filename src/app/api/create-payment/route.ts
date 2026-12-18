// The old membership checkout is retired: purchases go through /api/create-discipline-payment,
// which requires a signed-in account and records the purchase before payment.
export async function POST() {
  return Response.json(
    { error: "This checkout is no longer available. Unlock a discipline from the Workouts tab instead." },
    { status: 410 }
  );
}
