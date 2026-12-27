import { requireSession } from "@/server/auth";
import { readJson, route } from "@/server/http";
import { myProfile, updateProfile } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const GET = route(async (request) => {
  const deps = await getDeps();
  return { profile: await myProfile(deps, requireSession(deps, request)) };
});

export const POST = route(async (request) => {
  const deps = await getDeps();
  const session = requireSession(deps, request);
  const body = await readJson(request);
  return {
    profile: await updateProfile(deps, session, {
      handle: body.handle,
      isPublic: body.isPublic,
    }),
  };
});
