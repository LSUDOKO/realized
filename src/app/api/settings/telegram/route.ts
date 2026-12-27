import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { setTelegramChat } from "@/server/rules";
import { getDeps } from "@/server/runtime";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "message");
  const body = await readJson(request);
  return setTelegramChat(deps, session, body.chatId ?? null);
});
