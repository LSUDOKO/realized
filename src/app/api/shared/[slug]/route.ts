import { route } from "@/server/http";
import { getSharedReceipt } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const GET = route<RouteContext<"/api/shared/[slug]">>(
  async (_request, context) => {
    const { slug } = await context.params;
    return { receipt: await getSharedReceipt(await getDeps(), slug) };
  },
);
