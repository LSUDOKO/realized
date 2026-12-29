import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { tokenMarket } from "@/server/trading";

export const GET = route<RouteContext<"/api/tokens/[mint]/market">>(
  async (request, context) => {
    const deps = await getDeps();
    await limitClient(deps, request, "market");
    const { mint } = await context.params;
    return tokenMarket(deps, mint);
  },
);
