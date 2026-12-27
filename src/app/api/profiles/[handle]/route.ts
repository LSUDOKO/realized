import { route } from "@/server/http";
import { getProfile } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const GET = route<RouteContext<"/api/profiles/[handle]">>(
  async (_request, context) => {
    const { handle } = await context.params;
    return { profile: await getProfile(await getDeps(), handle) };
  },
);
