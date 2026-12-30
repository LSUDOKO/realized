"use client";
import type { ServiceStatus } from "@/server/status";
import { api } from "@/ui/api";
import { Btn, BtnLink, Note, Sheet } from "@/ui/kit";
import { useLoad } from "@/ui/use-load";

export function Checks() {
  const { data, error, loading, reload } = useLoad("status", () =>
    api<ServiceStatus>("/api/status"),
  );
  return (
    <>
      {loading ? (
        <Note>Checking services…</Note>
      ) : error || !data ? (
        <Note tone="error">{error || "Service checks unavailable."}</Note>
      ) : (
        <Sheet lit>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl">
              {data.simulated ? "Simulated services" : "Integration checks"}
            </h2>
            <span className="num text-xs text-faded">
              {new Date(data.checkedAt)
                .toISOString()
                .slice(0, 19)
                .replace("T", " ")}{" "}
              UTC
            </span>
          </div>
          <ul>
            {(
              [
                [
                  "Vibed Terminal · token list",
                  data.brand
                    ? `${data.brand.name} · ${data.brand.feePercent}% total trade fee`
                    : "Market list with at least one priced token",
                  data.terminal,
                ],
                [
                  "Price history",
                  "WIF · five-minute candles",
                  data.feeds?.candles,
                ],
                [
                  "Recent trades",
                  "WIF · at least one trade",
                  data.feeds?.trades,
                ],
                [
                  "Top holders",
                  "WIF · at least one holder",
                  data.feeds?.holders,
                ],
                [
                  "Vibed Cards API",
                  data.sandbox
                    ? "Sandbox account read"
                    : "Authenticated account read",
                  data.cards,
                ],
                [
                  "Solana RPC",
                  data.slot
                    ? `Confirmed slot ${data.slot.toLocaleString("en-US")}`
                    : "Confirmed slot lookup",
                  data.slot !== null,
                ],
                ["Postgres", "Trade table read", data.database],
              ] as const
            ).map(([name, detail, ok]) => (
              <li
                key={name}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-4"
              >
                <div>
                  <h3 className="font-semibold">{name}</h3>
                  <p className="text-sm text-faded">{detail}</p>
                </div>
                <span className={ok ? "text-accent" : "text-danger"}>
                  {ok ? "✓ Passed" : "Unavailable"}
                </span>
              </li>
            ))}
          </ul>
          {data.brand?.hostedUrl ? (
            <a
              href={data.brand.hostedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline underline-offset-4"
            >
              Open {data.brand.name} on Vibed ↗
            </a>
          ) : null}
          <p className="mt-3 text-sm text-faded">
            Results may be reused for one minute. These checks do not sign
            trades, move funds or confirm webhook delivery.
          </p>
        </Sheet>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Btn tone="glow" disabled={loading} onClick={reload}>
          Check again
        </Btn>
        <BtnLink href="/trade" tone="quiet">
          Trade
        </BtnLink>
        <BtnLink href="/replay" tone="quiet">
          Replay a sample receipt
        </BtnLink>
      </div>
    </>
  );
}
