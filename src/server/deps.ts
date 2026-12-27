import type { Chain } from "@/ports/chain";
import type { Clock } from "@/ports/clock";
import type { Db } from "@/ports/db";
import type { Notifier } from "@/ports/notifier";
import type { VibedCards } from "@/ports/vibed-cards";
import type { VibedTerminal } from "@/ports/vibed-terminal";
import type { Config } from "./config";

/** Everything a use case may reach. Tests pass fakes. */
export type Deps = {
  db: Db;
  clock: Clock;
  cards: VibedCards;
  terminal: VibedTerminal;
  chain: Chain;
  notifier: Notifier;
  config: Config;
};
