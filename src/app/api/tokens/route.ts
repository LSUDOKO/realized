import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { tokenList } from "@/server/market";
import { getDeps } from "@/server/runtime";
import { readMarket } from "@/server/trading";

export const GET = route(async (request) => {
  const deps = await getDeps();
  await limitClient(deps, request, "market");
  return readMarket("tokens", () => tokenList(deps));
});
