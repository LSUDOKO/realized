import { TIMEFRAMES, type Timeframe } from "@/ports/vibed-terminal";
import { badRequest, route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route<RouteContext<"/api/tokens/[mint]/candles">>(
  async (request, context) => {
    const { mint } = await context.params;
    const timeframe = new URL(request.url).searchParams.get("tf") ?? "5m";
    if (!TIMEFRAMES.includes(timeframe as Timeframe)) {
      throw badRequest("bad_timeframe", "That timeframe is not offered.");
    }
    const deps = await getDeps();
    return {
      candles: await deps.terminal.candles(mint, timeframe as Timeframe),
    };
  },
);
