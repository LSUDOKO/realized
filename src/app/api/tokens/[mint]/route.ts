import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { knownToken } from "@/server/trading";

export const GET = route<RouteContext<"/api/tokens/[mint]">>(
  async (_request, context) => {
    const { mint } = await context.params;
    return { token: await knownToken(await getDeps(), mint) };
  },
);
