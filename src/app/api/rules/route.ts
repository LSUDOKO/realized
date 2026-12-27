import { requireSession } from "@/server/auth";
import { ruleLimit } from "@/server/gate";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { createRule, listRules } from "@/server/rules";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return { rules: await listRules(deps, requireSession(deps, request)) };
});

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "money");
  return {
    rule: await createRule(
      deps,
      session,
      await readJson(request),
      ruleLimit(deps, session),
    ),
  };
});
