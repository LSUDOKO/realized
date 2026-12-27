import { createNonce } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";

export const POST = route(async (request) => {
  const deps = await getDeps();
  await limitClient(deps, request, "signIn");
  const body = await readJson(request);
  return createNonce(deps, body.wallet);
});
