import { requireSession } from "@/server/auth";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { portfolio } from "@/server/trading";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return portfolio(deps, requireSession(deps, request));
});
