import { sessionFrom } from "@/server/auth";
import { route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const session = sessionFrom(await getDeps(), request);
  return { wallet: session?.wallet ?? null };
});
