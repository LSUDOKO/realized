import { requireSession } from "@/server/auth";
import {
  abandonSweep,
  keepSweep,
  payForSweep,
  rebuildSweepSell,
  recordTransfer,
  sellSweep,
} from "@/server/cashout";
import { HttpError, readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";

export const POST = route<RouteContext<"/api/sweeps/[id]/[action]">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    await limitUser(deps, session, "money");
    const { id, action } = await context.params;
    const body = await readJson(request);
    switch (action) {
      case "rebuild":
        return rebuildSweepSell(deps, session, id);
      case "sell":
        return sellSweep(deps, session, {
          sweepId: id,
          fingerprint: body.fingerprint,
          signedTransaction: body.signedTransaction,
        });
      case "pay":
        return {
          sweep: await payForSweep(deps, session, {
            sweepId: id,
            loadAmount: body.loadAmount,
            phone: body.phone,
            cardType: body.cardType,
          }),
        };
      case "transfer":
        return {
          sweep: await recordTransfer(deps, session, {
            sweepId: id,
            signature: body.signature,
          }),
        };
      case "keep":
        return { sweep: await keepSweep(deps, session, id) };
      case "abandon":
        return { sweep: await abandonSweep(deps, session, id) };
      default:
        throw new HttpError(404, "not_found", "No such action.");
    }
  },
);
