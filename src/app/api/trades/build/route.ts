import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { buildTrade } from "@/server/trading";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  return buildTrade(deps, session, await readJson(request));
});
