import { route } from "@/server/http";
import { getDeps, getFakes } from "@/server/runtime";
import { handleTick } from "@/server/tick";

export const POST = route(async (request) => {
  const deps = await getDeps();
  // The fake Vibed sends nothing on its own, so the tick drains its queue.
  await (await getFakes())?.flush();
  return handleTick(deps, request);
});
