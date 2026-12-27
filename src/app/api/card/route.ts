import { requireSession } from "@/server/auth";
import { myCard } from "@/server/cards";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return { card: await myCard(deps, requireSession(deps, request)) };
});
