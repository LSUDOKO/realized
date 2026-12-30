import { json, route } from "@/server/http";
import { limitClient } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { startRun } from "@/server/sandbox-run";

/** Orders the virtual card of a new sandbox run. */
export const POST = route(async (request) => {
  const deps = await getDeps();
  await limitClient(deps, request, "run");
  return json({ run: await startRun(deps) }, { status: 201 });
});
