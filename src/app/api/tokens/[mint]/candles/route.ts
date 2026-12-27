import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { tokenCandles } from "@/server/trading";

export const GET = route<RouteContext<"/api/tokens/[mint]/candles">>(
  async (request, context) => {
    const { mint } = await context.params;
    const timeframe = new URL(request.url).searchParams.get("tf") ?? "5m";
    return { candles: await tokenCandles(await getDeps(), mint, timeframe) };
  },
);
