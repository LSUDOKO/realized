import { requireSession } from "@/server/auth";
import { badRequest, route } from "@/server/http";
import { getDeps } from "@/server/runtime";
import { settleSubmission } from "@/server/trading";

export const GET = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  const signature = new URL(request.url).searchParams.get("signature");
  if (!signature) throw badRequest("bad_request", "A signature is required.");
  return settleSubmission(deps, signature, session.userId);
});
