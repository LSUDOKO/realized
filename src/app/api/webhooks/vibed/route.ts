import { getDeps } from "@/server/runtime";
import { handleVibedWebhook } from "@/server/webhook";

export async function POST(request: Request) {
  // The signature is over these exact bytes, so read text, never JSON.
  const rawBody = await request.text();
  const result = await handleVibedWebhook(
    await getDeps(),
    rawBody,
    request.headers,
  );
  return Response.json(result.body, { status: result.status });
}
