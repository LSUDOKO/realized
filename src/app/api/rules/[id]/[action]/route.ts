import { requireSession } from "@/server/auth";
import { HttpError, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { cancelRule, rearmRule } from "@/server/rules";
import { getDeps } from "@/server/runtime";

export const POST = route<RouteContext<"/api/rules/[id]/[action]">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    await limitUser(deps, session, "money");
    const { id, action } = await context.params;
    if (action === "cancel")
      return { rule: await cancelRule(deps, session, id) };
    if (action === "rearm") return { rule: await rearmRule(deps, session, id) };
    throw new HttpError(404, "not_found", "No such action.");
  },
);
