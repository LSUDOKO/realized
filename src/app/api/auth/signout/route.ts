import { clearedCookie } from "@/server/auth";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const POST = route(async () => {
  const deps = await getDeps();
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": clearedCookie(deps.config.appUrl) } },
  );
});
