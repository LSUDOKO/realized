import { createNonce } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const POST = route(async (request) => {
  const body = await readJson(request);
  return createNonce(await getDeps(), body.wallet);
});
