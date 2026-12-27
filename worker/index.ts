import handler from "vinext/server/fetch-handler";

type Env = { NEXT_PUBLIC_APP_URL: string; CRON_SECRET: string };
type Context = Parameters<typeof handler.fetch>[2];

export default {
  fetch(request: Request, env: Env, ctx: Context) {
    return handler.fetch(request, env, ctx);
  },

  /** Every minute. Goes through the same guarded route as any other caller. */
  async scheduled(_event: unknown, env: Env, ctx: Context) {
    const response = await handler.fetch(
      new Request(new URL("/api/cron/tick", env.NEXT_PUBLIC_APP_URL), {
        method: "POST",
        headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
      }),
      env,
      ctx,
    );
    // The answer names the steps that failed and holds no user data. Throwing
    // marks the run as failed in the Cloudflare dashboard.
    const body = await response.text();
    if (!response.ok) throw new Error(`Tick answered ${response.status}`);
    console.log(`[cron] ${body}`);
  },
};
