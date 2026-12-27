"use client";

import Link from "next/link";
import { fmtTokens } from "@/domain/format";
import { api } from "./api";
import { Sheet } from "./kit";
import type { Sweep } from "./types";
import { useLoad } from "./use-load";

const OPEN: Record<string, string> = {
  quoted: "Not sold yet",
  sold: "Sold. The virtual card is not loaded yet",
  paying: "Waiting for your payment",
  loading: "Paid. The virtual card is loading",
};

/** Cash-outs that stopped half way, each with a way back in. */
export function OpenSweeps({
  wallet,
  except,
}: {
  wallet: string;
  except?: string;
}) {
  const { data } = useLoad(`sweeps:${wallet}`, () =>
    api<{ sweeps: Sweep[] }>("/api/sweeps"),
  );
  const open = (data?.sweeps ?? []).filter(
    (sweep) => sweep.state in OPEN && sweep.id !== except,
  );
  if (open.length === 0) return null;
  return (
    <Sheet className="mb-6">
      <h2 className="num text-sm font-semibold">Unfinished cash-outs</h2>
      <ul className="mt-2">
        {open.map((sweep) => (
          <li
            key={sweep.id}
            className="flex flex-wrap items-center justify-between gap-x-4 border-t border-dashed border-line py-1"
          >
            <span className="text-sm">
              <span className="num">
                {fmtTokens(sweep.sellAmount, sweep.decimals)} {sweep.symbol}
              </span>
              . {OPEN[sweep.state]}.
            </span>
            <Link
              href={`/cash-out?sweep=${sweep.id}`}
              className="flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
            >
              Continue
              <span className="sr-only"> the {sweep.symbol} cash-out</span>
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
