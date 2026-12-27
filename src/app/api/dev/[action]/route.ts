import { sessionFrom } from "@/server/auth";
import { devAction } from "@/server/dev";
import { HttpError, readJson, route } from "@/server/http";
import { getDeps, getFakes } from "@/server/runtime";

export const POST = route<RouteContext<"/api/dev/[action]">>(
  async (request, context) => {
    const fakes = await getFakes();
    // Without the fakes this route does not exist.
    if (!fakes) throw new HttpError(404, "not_found", "Not found.");
    const deps = await getDeps();
    const { action } = await context.params;
    return devAction(
      deps,
      fakes,
      sessionFrom(deps, request),
      action,
      await readJson(request),
    );
  },
);
