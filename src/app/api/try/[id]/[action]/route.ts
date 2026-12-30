import { HttpError, route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { buyOnRun, payRun } from "@/server/sandbox-run";

export const POST = route<RouteContext<"/api/try/[id]/[action]">>(
  async (request, context) => {
    const deps = await getDeps();
    await limitClient(deps, request, "runStep");
    const { id, action } = await context.params;
    switch (action) {
      case "pay":
        return { run: await payRun(deps, id) };
      case "buy":
        return { run: await buyOnRun(deps, id) };
      default:
        throw new HttpError(404, "not_found", "No such action.");
    }
  },
);
