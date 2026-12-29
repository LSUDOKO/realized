"use client";
import { useEffect, useState } from "react";
import { fmtUsd } from "@/domain/format";
import { Art } from "@/ui/art";
import { Btn, cx, Eyebrow, Line, Rule } from "@/ui/kit";
import { replay, type Scenario, scenarios } from "./model";

const pictures = [
  "coins",
  "candles",
  "slab",
  "receipt",
  "shield",
  "coins",
  "empty",
] as const;
const initial = { mode: "gain" as Scenario, index: 3 };

export function ReceiptReplay() {
  const [{ mode, index }, setFrame] = useState(initial);
  const [message, setMessage] = useState("");
  useEffect(() => {
    function sync() {
      const match = /^#(gain|loss|mixed)-([1-7])$/.exec(location.hash);
      setFrame(
        match
          ? { mode: match[1] as Scenario, index: Number(match[2]) - 1 }
          : initial,
      );
      setMessage("");
    }
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const frames = replay(mode);
  const current = frames[index];
  function select(mode: Scenario, index: number) {
    history.replaceState(history.state, "", `#${mode}-${index + 1}`);
    setFrame({ mode, index });
    setMessage("");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href);
      setMessage("Replay link copied.");
    } catch {
      setMessage("Copy the current address to share this step.");
    }
  }
  return (
    <>
      <Eyebrow>Sample data · No wallet needed</Eyebrow>
      <h1
        className="mt-3 text-5xl tracking-tight sm:text-6xl"
        style={{ fontFamily: "var(--font-display)" }}
      >
        Receipt replay
      </h1>
      <p className="mt-3 max-w-2xl text-faded">
        Trace one train ticket back to a WIF sale. These examples run the
        scoring code locally. They never move money or change the leaderboard.
      </p>
      <fieldset
        className="my-6 flex flex-wrap gap-2"
        aria-label="Funding scenario"
      >
        {(Object.keys(scenarios) as Scenario[]).map((key) => (
          <Btn
            key={key}
            aria-pressed={mode === key}
            tone={mode === key ? "glow" : "quiet"}
            onClick={() => select(key, index)}
          >
            {scenarios[key]}
          </Btn>
        ))}
      </fieldset>
      <div className="grid gap-5 lg:grid-cols-[.85fr_1.15fr]">
        <div className="sheet order-2 p-4 sm:p-6 lg:order-1">
          <h2 className="mb-3 text-lg font-semibold">Transaction history</h2>
          <ol>
            {frames.map((row, i) => (
              <li key={row.title}>
                <button
                  type="button"
                  onClick={() => select(mode, i)}
                  aria-current={i === index ? "step" : undefined}
                  className={cx(
                    "flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left transition-colors",
                    i === index
                      ? "bg-accent/10 text-accent"
                      : "hover:bg-white/5",
                  )}
                >
                  <span className="num text-xs text-faded">0{i + 1}</span>
                  {row.title}
                  <span className="num ml-auto text-xs">
                    ${fmtUsd(row.score)}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-right text-xs text-faded">
            Right column shows cumulative credit in USD.
          </p>
        </div>
        <div className="sheet sheet-lit order-1 p-5 sm:p-8 lg:order-2">
          <div aria-live="polite" aria-atomic="true">
            <div className="flex items-center justify-between">
              <div>
                <p className="num text-xs uppercase tracking-wider text-beam">
                  Step {index + 1} / {frames.length}
                </p>
                <h2 className="mt-2 text-3xl">{current.title}</h2>
              </div>
              <Art
                name={pictures[index]}
                className="size-24 shrink-0 sm:size-32"
                eager
              />
            </div>
            <p className="min-h-20 text-faded">{current.detail}</p>
            <Rule />
            <Line label="Virtual card balance">${fmtUsd(current.balance)}</Line>
            <Line label="Net ticket cost">${fmtUsd(current.spent)}</Line>
            <Line label="From WIF proceeds">${fmtUsd(current.fromTrade)}</Line>
            <Line label="Other funds">
              ${fmtUsd(current.spent - current.fromTrade)}
            </Line>
            <Rule />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Leaderboard credit</span>
              <strong className="num text-3xl text-accent">
                ${fmtUsd(current.score)}
              </strong>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <Btn
              tone="quiet"
              disabled={index === 0}
              onClick={() => select(mode, index - 1)}
            >
              Back
            </Btn>
            <Btn
              tone="glow"
              onClick={() => select(mode, (index + 1) % frames.length)}
            >
              {index === frames.length - 1 ? "Start over" : "Next event"}
            </Btn>
            <Btn tone="quiet" onClick={copy}>
              Copy link
            </Btn>
          </div>
          <output className="mt-2 text-sm text-accent">{message}</output>
        </div>
      </div>
    </>
  );
}
