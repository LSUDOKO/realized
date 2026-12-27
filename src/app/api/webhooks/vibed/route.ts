import { json, readText, route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { handleVibedWebhook } from "@/server/webhook";

export const POST = route(async (request) => {
  // The signature is over these exact bytes, so read text, never JSON.
  const rawBody = await readText(request);
  const result = await handleVibedWebhook(
    await getDeps(),
    rawBody,
    request.headers,
  );
  return json(result.body, { status: result.status });
});
