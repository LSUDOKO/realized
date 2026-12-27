import { badRequest, route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (query.length < 2 || query.length > 64) {
    throw badRequest("bad_query", "Search for 2 to 64 characters.");
  }
  const deps = await getDeps();
  return { tokens: await deps.terminal.search(query) };
});
