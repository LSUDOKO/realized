import { requireSession } from "@/server/auth";
import { listSweeps, startSweep } from "@/server/cashout";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return { sweeps: await listSweeps(deps, requireSession(deps, request)) };
});

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "money");
  const body = await readJson(request);
  return startSweep(deps, session, {
    wallet: body.wallet,
    mint: body.mint,
    amount: body.amount,
    ruleId: typeof body.ruleId === "string" ? body.ruleId : null,
  });
});
