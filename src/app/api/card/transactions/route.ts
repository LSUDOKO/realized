import { requireSession } from "@/server/auth";
import { cardTransactions } from "@/server/cards";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return cardTransactions(deps, requireSession(deps, request));
});
