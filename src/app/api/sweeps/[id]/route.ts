import { requireSession } from "@/server/auth";
import { cashOutQuote, refreshSweep } from "@/server/cashout";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route<RouteContext<"/api/sweeps/[id]">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    const { id } = await context.params;
    const sweep = await refreshSweep(deps, session, id);
    return {
      sweep,
      quote:
        sweep.state === "sold" ? await cashOutQuote(deps, session, id) : null,
    };
  },
);
