import { badRequest, route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { readMarket } from "@/server/trading";

export const GET = route(async (request) => {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (query.length < 2 || query.length > 64) {
    throw badRequest("bad_query", "Search for 2 to 64 characters.");
  }
  const deps = await getDeps();
  await limitClient(deps, request, "market");
  return {
    tokens: await readMarket("search", () => deps.terminal.search(query)),
  };
});
