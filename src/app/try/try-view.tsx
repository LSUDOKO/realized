"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { fmtUsd } from "@/domain/format";
import { api, messageOf } from "@/ui/api";
import { Btn, BtnLink, cx, Line, Note, Rule, Sheet } from "@/ui/kit";
import type { SandboxRun } from "@/ui/types";

const ASK_EVERY = 1500;
const GIVE_UP = 90_000;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** What each event means, for someone who has never seen a webhook. */
const MEANING: Record<string, string> = {
  "card.issued": "The virtual card exists",
  "payment.completed": "Paid, and the load is on the virtual card",
  "topup.completed": "The load is on the virtual card",
  "card.transaction": "Money moved on the virtual card",
};

function Step({
  number,
  title,
  stage,
  children,
}: {
  number: number;
  title: string;
  stage: "todo" | "now" | "done";
  children?: ReactNode;
}) {
  return (
    <li
      aria-current={stage === "now" ? "step" : undefined}
      className={cx(
        "border-t border-line py-4 first:border-t-0 first:pt-0",
        stage === "todo" && "text-faded",
      )}
    >
      <h2 className="flex items-baseline gap-3 font-semibold">
        <span aria-hidden="true" className="num text-accent">
          {number}
        </span>
        <span className="grow">{title}</span>
        <span className="text-xs font-normal text-faded">
          {{ todo: "Not started", now: "Your turn", done: "Done" }[stage]}
        </span>
      </h2>
      {stage === "todo" ? null : <div className="mt-2">{children}</div>}
    </li>
  );
}

function Answered({ ms }: { ms: number | null }) {
  if (ms === null) return null;
  return <Line label="Vibed answered in">{seconds(ms)}</Line>;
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
  /** Set when an event takes too long. Pressing "Check again" clears it. */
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
    } finally {
      setWorking(false);
    }
  }

  const state = run?.state;
  const ordered = run !== null && state !== "failed" && state !== "ordering";
  const loaded = state === "loaded" || state === "buying" || state === "bought";
  const bought = state === "bought";
  const resuming = known !== null && run === null && problem === null;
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
    <div className="grid items-start gap-6 lg:grid-cols-[1.3fr_1fr]">
      <Sheet lit>
        <ol>
          <Step
            number={1}
            title="A sample trade"
            stage={traded ? "done" : "now"}
          >
            <p className="text-sm text-faded">
              Sample numbers. This trade never happened.
            </p>
            {traded ? (
              <>
                <Line label="Bought for">{fmtUsd(cost)} USDC</Line>
                <Line label="Sold for">{fmtUsd(proceeds)} USDC</Line>
                <Line label="Profit, on paper" strong>
                  {fmtUsd(BigInt(proceeds) - BigInt(cost), { sign: true })} USD
                </Line>
              </>
            ) : (
              <Btn
                tone="glow"
                className="mt-3 w-full"
                onClick={() => setTraded(true)}
              >
                Run the sample trade
              </Btn>
            )}
          </Step>

          <Step
            number={2}
            title="Order a virtual card"
            stage={ordered ? "done" : traded ? "now" : "todo"}
          >
            {ordered ? (
              <>
                <Line label="Vibed asks for">{fmtUsd(run.price)} USDC</Line>
                <Line label="To load">{fmtUsd(load)} USD</Line>
                <Answered ms={run.calls.order} />
              </>
            ) : resuming ? (
              <p className="text-sm text-faded">Loading your run.</p>
            ) : (
              <Btn
                tone="glow"
                className="mt-1 w-full"
                disabled={working}
                onClick={() => press("/api/try")}
              >
                {working ? "Asking Vibed" : "Order it on the sandbox"}
              </Btn>
            )}
          </Step>

          <Step
            number={3}
            title={`Load it with ${fmtUsd(load)} USD`}
            stage={loaded ? "done" : ordered ? "now" : "todo"}
          >
            {loaded ? (
              <>
                <Line label="On the virtual card" strong>
                  {fmtUsd(run?.loaded)} USD
                </Line>
                <Answered ms={run?.calls.pay ?? null} />
              </>
            ) : state === "paying" ? (
              wait
            ) : (
              <>
                <p className="text-sm text-faded">
                  Vibed&rsquo;s sandbox plays the customer who pays. No USDC
                  moves.
                </p>
                <Btn
                  tone="glow"
                  className="mt-3 w-full"
                  disabled={working}
                  onClick={() => press(`/api/try/${run?.id}/pay`)}
                >
                  {working ? "Asking Vibed" : "Let the sandbox pay"}
                </Btn>
              </>
            )}
          </Step>

          <Step
            number={4}
            title={`Spend ${fmtUsd(purchase)} USD`}
            stage={bought ? "done" : loaded ? "now" : "todo"}
          >
            {bought ? (
              <Answered ms={run?.calls.buy ?? null} />
            ) : state === "buying" ? (
              wait
            ) : (
              <Btn
                tone="glow"
                className="mt-1 w-full"
                disabled={working}
                onClick={() => press(`/api/try/${run?.id}/buy`)}
              >
                {working ? "Asking Vibed" : `Buy something at ${merchant}`}
              </Btn>
            )}
          </Step>

          <Step
            number={5}
            title="Refund it"
            stage={refunded ? "done" : bought ? "now" : "todo"}
          >
            <p className="text-sm text-faded">
              Vibed&rsquo;s sandbox has no refund button. Our ledger code
              computes this step, with no event from Vibed.
            </p>
            {refunded ? null : (
              <Btn
                tone="glow"
                className="mt-3 w-full"
                onClick={() => setRefunded(true)}
              >
                Refund the purchase
              </Btn>
            )}
          </Step>
        </ol>
        {problem ? (
          <div className="mt-2">
            <Note tone="error">{problem}</Note>
          </div>
        ) : null}
        {refunded || state === "failed" || (known && problem && !run) ? (
          <div className="mt-4 flex flex-wrap gap-2">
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

      <div className="space-y-6">
        <Sheet>
          <h2 className="text-lg font-semibold">Signed events from Vibed</h2>
          <p className="mt-1 text-sm text-faded">
            Vibed calls our server. We check each signature before we believe a
            word of it.
          </p>
          <ul aria-live="polite" className="mt-3">
            {(run?.events ?? []).map((event) => (
              <li
                key={event.id}
                className="border-t border-line py-2 text-sm first:border-t-0"
              >
                <span className="flex flex-wrap justify-between gap-x-3">
                  <span className="num font-semibold">{event.type}</span>
                  <span className="num text-faded">
                    after {seconds(event.after)}
                  </span>
                </span>
                <span className="block text-faded">
                  {MEANING[event.type] ?? "Another event for this run"}
                </span>
                <span className="block text-up">Signature verified</span>
              </li>
            ))}
          </ul>
          {run?.events.length ? null : (
            <p className="text-sm text-faded">None yet.</p>
          )}
        </Sheet>

        {bought && run ? (
          <Sheet feed>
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
          </Sheet>
        ) : null}
      </div>
    </div>
  );
}
