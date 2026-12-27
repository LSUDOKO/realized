import { requireSession } from "@/server/auth";
import { route } from "@/server/http";
import { listReceipts } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return { receipts: await listReceipts(deps, requireSession(deps, request)) };
});
