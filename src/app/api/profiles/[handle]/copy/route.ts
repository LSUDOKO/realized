import { requireSession } from "@/server/auth";
import { route } from "@/server/http";
import { copyExits } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const POST = route<RouteContext<"/api/profiles/[handle]/copy">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    const { handle } = await context.params;
    return copyExits(deps, session, handle);
  },
);
