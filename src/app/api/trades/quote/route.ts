import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { quoteTrade } from "@/server/trading";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "money");
  return quoteTrade(deps, session, await readJson(request));
});
