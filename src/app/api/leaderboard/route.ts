import { route } from "@/server/http";
import { leaderboard } from "@/server/leaderboard";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  const period = new URL(request.url).searchParams.get("period");
  return leaderboard(deps, period === "all" ? "all" : "week");
});
