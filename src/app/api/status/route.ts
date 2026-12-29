import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { serviceStatus } from "@/server/status";

export const GET = route(async () => serviceStatus(await getDeps()));
