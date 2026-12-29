import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { readMarket, tokenCandles } from "@/server/trading";

export const GET = route<RouteContext<"/api/tokens/[mint]/candles">>(
  async (request, context) => {
    const deps = await getDeps();
    await limitClient(deps, request, "market");
    const { mint } = await context.params;
    const timeframe = new URL(request.url).searchParams.get("tf") ?? "5m";
    return {
      candles: await readMarket("candles", () =>
        tokenCandles(deps, mint, timeframe),
      ),
    };
  },
);
