import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { setTelegramChat } from "@/server/rules";
import { getDeps } from "@/server/runtime";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  const body = await readJson(request);
  return setTelegramChat(deps, session, body.chatId ?? null);
});
