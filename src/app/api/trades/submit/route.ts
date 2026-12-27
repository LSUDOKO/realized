import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";
import { submitTrade } from "@/server/trading";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  await limitUser(deps, session, "money");
  const body = await readJson(request);
  return submitTrade(deps, session, {
    mint: body.mint,
    fingerprint: body.fingerprint,
    signedTransaction: body.signedTransaction,
  });
});
