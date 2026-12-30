import { route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { readRun } from "@/server/sandbox-run";

export const GET = route<RouteContext<"/api/try/[id]">>(
  async (request, context) => {
    const deps = await getDeps();
    await limitClient(deps, request, "runStep");
    return { run: await readRun(deps, (await context.params).id) };
  },
);
