import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route(async () => {
  const deps = await getDeps();
  return { tokens: await deps.terminal.tokens() };
});
