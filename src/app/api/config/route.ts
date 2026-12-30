import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

/** What the browser needs to know about this deployment. No secret in it. */
export const GET = route(async () => {
  const { config, clock } = await getDeps();
  return {
    fakes: config.fakes,
    sandbox: config.sandbox,
    tokenGate: config.tokenMint !== null,
    minLiquidity: config.minLiquidity,
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    now: clock.now(),
  };
});
