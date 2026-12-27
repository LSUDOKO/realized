import { sessionCookie, verifySignIn } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { getDeps } from "@/server/runtime";

export const POST = route(async (request) => {
  const deps = await getDeps();
  const body = await readJson(request);
  const { session, token } = await verifySignIn(deps, {
    wallet: body.wallet,
    nonce: body.nonce,
    signature: body.signature,
  });
  return Response.json(
    { wallet: session.wallet },
    { headers: { "Set-Cookie": sessionCookie(token, deps.config.appUrl) } },
  );
});
