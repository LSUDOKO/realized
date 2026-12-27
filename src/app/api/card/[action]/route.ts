import { requireSession } from "@/server/auth";
import {
  cardCodes,
  cardWalletLink,
  freezeCard,
  revealCard,
  unfreezeCard,
} from "@/server/cards";
import { HttpError, json, route } from "@/server/http";
import { limitUser } from "@/server/limits";
import { getDeps } from "@/server/runtime";

// Card details must never sit in a cache between Vibed and the owner.
const PRIVATE = { headers: { "Cache-Control": "no-store" } };

export const POST = route<RouteContext<"/api/card/[action]">>(
  async (request, context) => {
    const deps = await getDeps();
    const session = requireSession(deps, request);
    await limitUser(deps, session, "money");
    const { action } = await context.params;
    switch (action) {
      case "reveal":
        return json({ details: await revealCard(deps, session) }, PRIVATE);
      case "codes":
        return json({ codes: await cardCodes(deps, session) }, PRIVATE);
      case "wallet-link":
        return json(await cardWalletLink(deps, session), PRIVATE);
      case "freeze":
        return { card: await freezeCard(deps, session) };
      case "unfreeze":
        return { card: await unfreezeCard(deps, session) };
      default:
        throw new HttpError(404, "not_found", "No such action.");
    }
  },
);
