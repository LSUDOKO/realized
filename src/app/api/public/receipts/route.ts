import { route } from "@/server/http";
import { latestSharedReceipts } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const GET = route(async () => ({
  receipts: await latestSharedReceipts(await getDeps()),
}));
