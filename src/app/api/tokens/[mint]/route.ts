import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { knownToken, readMarket } from "@/server/trading";

export const GET = route<RouteContext<"/api/tokens/[mint]">>(
  async (request, context) => {
    const deps = await getDeps();
    await limitClient(deps, request, "market");
    const { mint } = await context.params;
    return { token: await readMarket("token", () => knownToken(deps, mint)) };
  },
);
