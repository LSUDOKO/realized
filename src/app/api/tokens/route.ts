import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  await limitClient(deps, request, "market");
  return { tokens: await deps.terminal.tokens() };
});
