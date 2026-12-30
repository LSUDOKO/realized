import { requireSession } from "@/server/auth";
import {
  listSales,
  listSweeps,
  startSweep,
  startSweepFromSale,
} from "@/server/cashout";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  const [sweeps, sales] = await Promise.all([
    listSweeps(deps, session),
    listSales(deps, session),
  ]);
  return { sweeps, sales };
});

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "money");
  const body = await readJson(request);
  if (body.tradeId !== undefined)
    return startSweepFromSale(deps, session, body.tradeId);
  return startSweep(deps, session, {
    wallet: body.wallet,
    mint: body.mint,
    amount: body.amount,
    ruleId: typeof body.ruleId === "string" ? body.ruleId : null,
  });
});
