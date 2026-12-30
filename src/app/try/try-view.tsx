"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { fmtUsd } from "@/domain/format";
import { api, messageOf } from "@/ui/api";
import { Btn, BtnLink, cx, Line, Note, Rule, Sheet } from "@/ui/kit";
import type { SandboxRun } from "@/ui/types";

const ASK_EVERY = 1500;
const GIVE_UP = 90_000;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** What an event means, for someone who has never seen a webhook. */
function meaning({ type, amount }: SandboxRun["events"][number]): string {
  switch (type) {
    case "card.issued":
      return "The virtual card exists";
    case "payment.completed":
      return "Paid, so the load goes on the virtual card";
    case "topup.completed":
      return `${fmtUsd(amount)} USD went on the virtual card`;
    case "card.transaction":
      return amount?.startsWith("-")
        ? `${fmtUsd(amount.slice(1))} USD spent`
        : `${fmtUsd(amount)} USD went on the virtual card`;
    default:
      return "Another event for this run";
  }
}

/** One step. A finished one keeps its heading and says what came of it. */
function Step({
  number,
  title,
  stage,
  result,
  children,
}: {
  number: number;
  title: string;
  stage: "todo" | "now" | "done";
  result?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li
      aria-current={stage === "now" ? "step" : undefined}
      className="border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0"
    >
      <h2
        className={cx(
          "flex items-baseline gap-3 font-semibold",
          stage === "todo" && "text-faded",
        )}
      >
        <span aria-hidden="true" className="num text-accent">
          {stage === "done" ? "✓" : number}
        </span>
        <span className="grow">{title}</span>
        <span className="text-xs font-normal text-faded">
          {{ todo: "Not started", now: "Your turn", done: "Done" }[stage]}
        </span>
      </h2>
      {stage === "done" && result ? (
        <p className="pl-[1.35rem] text-sm text-faded">{result}</p>
      ) : null}
      {stage === "now" ? (
        <div className="mt-2 pl-[1.35rem]">{children}</div>
      ) : null}
    </li>
  );
}

export function TryView({
  cost,
  proceeds,
  load,
  purchase,
  merchant,
}: {
  cost: string;
  proceeds: string;
  load: string;
  purchase: string;
  merchant: string;
}) {
  const router = useRouter();
  const known = useSearchParams().get("run");
  const [traded, setTraded] = useState(known !== null);
  const [run, setRun] = useState<SandboxRun | null>(null);
  const [refunded, setRefunded] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set when an event takes too long. "Check again" clears it. */
  const [late, setLate] = useState(false);

  const id = run?.id ?? known;
  const read = useCallback(async () => {
    if (!id) return;
    try {
      setRun((await api<{ run: SandboxRun }>(`/api/try/${id}`)).run);
      setProblem(null);
    } catch (cause) {
      setProblem(messageOf(cause));
    }
  }, [id]);

  // A reload picks the run up where it was.
  useEffect(() => {
    if (known && !run) void read();
  }, [known, run, read]);

  const waiting = run?.state === "paying" || run?.state === "buying";
  useEffect(() => {
    if (!waiting || late) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > GIVE_UP) setLate(true);
      else void read();
    }, ASK_EVERY);
    return () => clearInterval(timer);
  }, [waiting, late, read]);

  async function press(path: string) {
    setWorking(true);
    setProblem(null);
    setLate(false);
    try {
      const next = (await api<{ run: SandboxRun }>(path, {})).run;
      setRun(next);
      if (next.id !== known) {
        router.replace(`/try?run=${next.id}`, { scroll: false });
      }
    } catch (cause) {
      setProblem(messageOf(cause));
      // The step may have gone through although its answer was lost.
      if (id) void read().then(() => setProblem(messageOf(cause)));
    } finally {
      setWorking(false);
    }
  }

  const state = run?.state;
  const ordered = run !== null && state !== "failed" && state !== "ordering";
  const loaded = state === "loaded" || state === "buying" || state === "bought";
  const bought = state === "bought";
  const lost = known !== null && run === null && problem !== null;
  const over = refunded || state === "failed" || lost;
  const stage = (done: boolean, ready: boolean) =>
    done ? "done" : ready && !over ? "now" : "todo";
  const answered = (ms: number | null | undefined) =>
    ms === null || ms === undefined ? "" : ` Answered in\u00a0${seconds(ms)}.`;

  // The pressed button goes away with its step, so the keyboard moves to the next.
  const steps = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const place = `${traded} ${state} ${refunded}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the run gets to a new place
  useEffect(() => {
    const next = steps.current?.querySelector<HTMLElement>(
      "[aria-current=step] button, [data-over] button",
    );
    if (!moved.current || !next) return;
    moved.current = false;
    next.focus();
  }, [place]);

  const step = (label: string, onClick: () => void) => (
    <Btn
      tone="glow"
      className="w-full"
      disabled={working}
      onClick={() => {
        moved.current = true;
        onClick();
      }}
    >
      {working ? "Asking Vibed" : label}
    </Btn>
  );
  const wait = late ? (
    <div className="space-y-3">
      <Note>
        Vibed has not sent the event yet. It can take longer than this page
        waits.
      </Note>
      <Btn
        tone="quiet"
        onClick={() => {
          setLate(false);
          void read();
        }}
      >
        Check again
      </Btn>
    </div>
  ) : (
    <output className="block text-sm">
      Waiting for Vibed&rsquo;s signed event.
    </output>
  );

  return (
    <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-[1.25fr_1fr_.9fr]">
      <div ref={steps}>
        <Sheet lit>
          <ol>
            <Step
              number={1}
              title={traded ? "Sample trade sold" : "Sell a sample trade"}
              stage={stage(traded, true)}
              result={`Sample: bought for ${fmtUsd(cost)}, sold for ${fmtUsd(proceeds)} USDC.`}
            >
              <p className="mb-3 text-sm text-faded">
                Sample numbers: bought for {fmtUsd(cost)}, sold for{" "}
                {fmtUsd(proceeds)} USDC. This trade never happened.
              </p>
              {step("Run the sample trade", () => setTraded(true))}
            </Step>
            <Step
              number={2}
              title={ordered ? "Virtual card ordered" : "Order a virtual card"}
              stage={stage(ordered, traded)}
              result={`Vibed asks for ${fmtUsd(run?.price)} USDC, fees included.${answered(run?.calls.order)}`}
            >
              {known && !run ? (
                <p className="text-sm text-faded">Loading your run.</p>
              ) : (
                step("Order it on the sandbox", () => press("/api/try"))
              )}
            </Step>
            <Step
              number={3}
              title={
                loaded
                  ? `${fmtUsd(run?.loaded)} USD on the virtual card`
                  : `Load it with ${fmtUsd(load)} USD`
              }
              stage={stage(loaded, ordered)}
              result={`Paid by the sandbox. No USDC moved.${answered(run?.calls.pay)}`}
            >
              {state === "paying" ? (
                wait
              ) : (
                <>
                  <p className="mb-3 text-sm text-faded">
                    The sandbox plays the customer who pays. No USDC moves.
                  </p>
                  {step("Let the sandbox pay", () =>
                    press(`/api/try/${id}/pay`),
                  )}
                </>
              )}
            </Step>
            <Step
              number={4}
              title={
                bought
                  ? `${fmtUsd(run?.spent)} USD spent`
                  : `Spend ${fmtUsd(purchase)} USD`
              }
              stage={stage(bought, loaded)}
              result={`At ${merchant}, a sandbox purchase.${answered(run?.calls.buy)}`}
            >
              {state === "buying"
                ? wait
                : step(`Buy something at ${merchant}`, () =>
                    press(`/api/try/${id}/buy`),
                  )}
            </Step>
            <Step
              number={5}
              title={refunded ? "Purchase refunded" : "Refund it"}
              stage={stage(refunded, bought)}
              result="Computed by our ledger code. The sandbox can’t send a refund."
            >
              <p className="mb-3 text-sm text-faded">
                The sandbox can&rsquo;t send a refund, so our ledger code
                computes this step. No event comes from Vibed.
              </p>
              {step("Refund the purchase", () => setRefunded(true))}
            </Step>
          </ol>
          {problem ? (
            <div className="mt-3">
              <Note tone="error">{problem}</Note>
            </div>
          ) : null}
          {state === "failed" ? (
            <div className="mt-3">
              <Note tone="error">
                Vibed&rsquo;s sandbox ended this run early. No money moved.
              </Note>
            </div>
          ) : null}
          {over ? (
            <div data-over className="mt-4 flex flex-wrap gap-2">
              {/* A full load, so nothing of the old run is left. */}
              <Btn onClick={() => window.location.assign("/try")}>
                Start again
              </Btn>
              <BtnLink tone="quiet" href="/trade">
                See real markets
              </BtnLink>
            </div>
          ) : null}
        </Sheet>
      </div>

      <Sheet>
        <h2 className="text-lg font-semibold">Signed events from Vibed</h2>
        <p className="mt-1 text-sm text-faded">
          Vibed calls our server. We check each signature before we use the
          event.
        </p>
        <ul aria-live="polite" className="mt-3">
          {(run?.events ?? []).map((event) => (
            <li
              key={event.id}
              className="border-t border-line py-2 text-sm first:border-t-0"
            >
              <span className="flex flex-wrap justify-between gap-x-3">
                <span className="num font-semibold">{event.type}</span>
                <span className="num text-faded">{seconds(event.after)}</span>
              </span>
              <span className="block text-faded">{meaning(event)}</span>
              <span className="block text-xs font-medium text-accent">
                Signature verified
              </span>
            </li>
          ))}
        </ul>
        {run?.events.length ? (
          <p className="text-xs text-faded">
            Times count from the button you pressed.
          </p>
        ) : (
          <p className="text-sm text-faded">None yet.</p>
        )}
      </Sheet>

      {bought && run ? (
        <div className="slip-wrap feed md:max-lg:col-span-2">
          <div className="slip px-6 pt-6">
            <h2 className="text-lg font-semibold">Receipt</h2>
            <p className="text-sm text-faded">Sandbox. It scores nowhere.</p>
            <Rule />
            <Line label={merchant}>{fmtUsd(run.spent)} USD</Line>
            {refunded ? (
              <Line label="Refunded">-{fmtUsd(run.spent)} USD</Line>
            ) : null}
            <Line label="Profit credited" strong accent>
              {fmtUsd(refunded ? run.creditedAfterRefund : run.credited)} USD
            </Line>
            <p className="mt-2 text-sm text-faded">
              {refunded
                ? "The money went back on the virtual card, so the credit is gone."
                : "Half of the sale was profit, so half of each dollar spent counts."}
            </p>
          </div>
        </div>
      ) : (
        <Sheet className="md:max-lg:col-span-2">
          <h2 className="text-lg font-semibold">Receipt</h2>
          <p className="mt-1 text-sm text-faded">
            It appears when the event for the purchase arrives. Until then the
            profit is on paper and counts for nothing.
          </p>
        </Sheet>
      )}
    </div>
  );
}
