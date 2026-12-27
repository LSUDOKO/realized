import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { shareReceipt } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const POST = route<RouteContext<"/api/receipts/[id]/share">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    const { id } = await context.params;
    const body = await readJson(request);
    return {
      receipt: await shareReceipt(deps, session, id, {
        shared: body.shared,
        showMerchant: body.showMerchant,
      }),
    };
  },
);
