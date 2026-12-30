"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtDate, fmtPrice, fmtShare, fmtTokens } from "@/domain/format";
import { parseDecimal, parsePrice } from "@/domain/money";
import { api, messageOf } from "@/ui/api";
import { Btn, BtnLink, cx, Rule as Divider, Line, Note, Sheet } from "@/ui/kit";
import { NeedWallet } from "@/ui/need-wallet";
import { refreshAll } from "@/ui/refresh";
import type { Me, Portfolio, Rule } from "@/ui/types";
import { useLoad } from "@/ui/use-load";

const STATE: Record<Rule["state"], string> = {
  active: "Watching the price",
  fired: "Fired. Waiting for you to sell",
  done: "Done. You sold",
  cancelled: "Cancelled",
};

/** Starting points. Each fills in the form, and the trader saves it. */
const TEMPLATES = [
  {
    name: "My money back",
    says: "Sell half at 2x. That brings in what you paid, before fees.",
    multiple: "2",
    share: "50",
  },
  {
    name: "A quarter early",
    says: "Sell a quarter at 1.5x and keep the rest.",
    multiple: "1.5",
    share: "25",
  },
  {
    name: "All of it",
    says: "Sell everything at 3x.",
    multiple: "3",
    share: "100",
  },
] as const;

function RuleSheet({ rule }: { rule: Rule }) {
  const [problem, setProblem] = useState<string | null>(null);
  const act = (action: "cancel" | "rearm") =>
    api(`/api/rules/${rule.id}/${action}`, {}).then(
      () => {
        setProblem(null);
        refreshAll();
      },
      (cause) => setProblem(`${messageOf(cause)} The rule did not change.`),
    );
  const open = rule.state === "active" || rule.state === "fired";
  return (
    <li>
      <Sheet>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="num text-lg font-semibold">{rule.symbol}</h3>
          <span className="num text-xs">{STATE[rule.state]}</span>
        </div>
        <p className="mt-1 text-sm">
          Sell {fmtShare(rule.shareBps)} {rule.trigger}.
        </p>
        <Divider />
        <Line label="Fires at, USD">{fmtPrice(rule.triggerPrice)}</Line>
        <Line label={`Would sell today, ${rule.symbol}`}>
          {fmtTokens(rule.sellAmount, rule.decimals)}
        </Line>
        {rule.firedAt ? (
          <Line label="Fired">{fmtDate(rule.firedAt, "time")}</Line>
        ) : null}
        {open ? <Divider /> : null}
        <div className="flex flex-wrap gap-2">
          {rule.state === "fired" ? (
            <>
              <BtnLink href={`/cash-out?rule=${rule.id}`} tone="glow">
                Sell and cash out
                <span className="sr-only"> {rule.symbol}</span>
              </BtnLink>
              <Btn tone="quiet" onClick={() => act("rearm")}>
                Not now, keep watching
              </Btn>
            </>
          ) : null}
          {open ? (
            <Btn tone="quiet" onClick={() => act("cancel")}>
              Cancel this rule
              <span className="sr-only"> for {rule.symbol}</span>
            </Btn>
          ) : null}
        </div>
        {problem ? (
          <div className="mt-2">
            <Note tone="error">{problem}</Note>
          </div>
        ) : null}
      </Sheet>
    </li>
  );
}

function NewRule({ wallet }: { wallet: string }) {
  const params = useSearchParams();
  const portfolio = useLoad(`portfolio:${wallet}`, () =>
    api<Portfolio>("/api/portfolio"),
  );
  const positions = portfolio.data?.positions ?? [];
  const [mint, setMint] = useState(params.get("mint") ?? "");
  const [kind, setKind] = useState<"multiple" | "price">("multiple");
  const [value, setValue] = useState("2");
  const [share, setShare] = useState("50");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!mint && positions.length > 0) setMint(positions[0].mint);
  }, [mint, positions]);
  const position = positions.find((p) => p.mint === mint) ?? null;

  // What the trader typed, in the units the API takes.
  let triggerValue: string | null = null;
  let shareBps: number | null = null;
  let typo: string | null = null;
  try {
    triggerValue =
      kind === "multiple"
        ? parseDecimal(value.trim(), 4).toString()
        : parsePrice(value.trim()).toString();
    shareBps = Number(parseDecimal(share.trim(), 2));
  } catch {
    typo = "Enter numbers, like 2 and 50.";
  }
  if (!typo && kind === "multiple" && BigInt(triggerValue ?? 0) <= 10_000n) {
    typo = "The multiple must be above 1x: a rule can't fire at a loss.";
  } else if (
    !typo &&
    (shareBps === null || shareBps < 1 || shareBps > 10_000)
  ) {
    typo = "The share to sell must be from 0.01% to 100%.";
  }

  async function save() {
    setWorking(true);
    setProblem(null);
    setSaved(null);
    try {
      const { rule } = await api<{ rule: Rule }>("/api/rules", {
        wallet,
        mint,
        triggerKind: kind,
        triggerValue,
        shareBps,
      });
      setSaved(
        `Saved: sell ${fmtShare(rule.shareBps)} of your ${rule.symbol} ${rule.trigger}.`,
      );
    } catch (cause) {
      setProblem(`${messageOf(cause)} No rule was saved.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  if (portfolio.data && positions.length === 0) {
    return (
      <Sheet className="max-w-md">
        <p className="mb-4">
          An exit rule belongs to a token you hold. Buy one first.
        </p>
        <BtnLink href="/trade">Find a token</BtnLink>
      </Sheet>
    );
  }

  return (
    <Sheet lit className="max-w-xl">
      <h2 className="text-lg font-semibold">New exit rule</h2>
      <label
        htmlFor="rule-token"
        className="mt-3 mb-1 block text-sm font-semibold"
      >
        Token
      </label>
      <select
        id="rule-token"
        value={mint}
        onChange={(event) => setMint(event.target.value)}
        className="num min-h-11 w-full field px-3"
      >
        {positions.map((p) => (
          <option key={p.mint} value={p.mint}>
            {p.symbol}: you hold {fmtTokens(p.balance, p.decimals)}
          </option>
        ))}
      </select>

      <fieldset className="mt-4">
        <legend className="mb-1 text-sm font-semibold">
          Start from a template
        </legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {TEMPLATES.map((template) => {
            const chosen =
              kind === "multiple" &&
              value === template.multiple &&
              share === template.share;
            return (
              <button
                key={template.name}
                type="button"
                aria-pressed={chosen}
                onClick={() => {
                  setKind("multiple");
                  setValue(template.multiple);
                  setShare(template.share);
                }}
                className={cx(
                  "rounded-xl border p-4 text-left text-xs transition-colors hover:bg-ink/5",
                  chosen
                    ? "border-accent bg-accent/10 shadow-[0_0_24px_-8px_#5b9bff]"
                    : "border-line",
                )}
              >
                <span className="mb-1 block text-sm font-semibold">
                  {template.name}
                </span>
                {template.says}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="mb-1 text-sm font-semibold">Fire when</legend>
        {(
          [
            ["multiple", "The price reaches a multiple of my average cost"],
            ["price", "The price reaches a set price"],
          ] as const
        ).map(([option, label]) => (
          <label
            key={option}
            className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"
          >
            <input
              type="radio"
              name="rule-kind"
              checked={kind === option}
              onChange={() => {
                setKind(option);
                setValue(option === "multiple" ? "2" : "");
              }}
              className="h-4 w-4"
            />
            {label}
          </label>
        ))}
      </fieldset>

      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="rule-value"
            className="mb-1 block text-sm font-semibold"
          >
            {kind === "multiple" ? "Multiple, like 2 for 2x" : "Price, in USD"}
          </label>
          <input
            id="rule-value"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className="num min-h-11 w-full field px-3 text-right"
          />
        </div>
        <div>
          <label
            htmlFor="rule-share"
            className="mb-1 block text-sm font-semibold"
          >
            Share to sell, in percent
          </label>
          <input
            id="rule-share"
            inputMode="decimal"
            autoComplete="off"
            value={share}
            onChange={(event) => setShare(event.target.value)}
            className="num min-h-11 w-full field px-3 text-right"
          />
        </div>
      </div>
      {position ? (
        <p className="num mt-2 text-xs text-faded">
          {position.symbol} is at {fmtPrice(position.price)} USD. Your average
          cost is {fmtPrice(position.averageCost)} USD.
        </p>
      ) : null}

      <p className="mt-3 text-sm text-faded">
        A rule never sells for you. When it fires you get an alert, and the sale
        waits for your signature.
      </p>
      <div className="mt-3 space-y-2" aria-live="polite">
        {typo ? <p className="text-sm">{typo}</p> : null}
        {problem ? <Note tone="error">{problem}</Note> : null}
        {saved ? <Note>{saved}</Note> : null}
      </div>
      <Btn
        tone="glow"
        className="mt-3 w-full"
        disabled={working || typo !== null || !mint}
        onClick={save}
      >
        {working ? "Saving" : "Save the rule"}
      </Btn>
    </Sheet>
  );
}

function Loaded({ wallet }: { wallet: string }) {
  const rules = useLoad(`rules:${wallet}`, () =>
    api<{ rules: Rule[] }>("/api/rules"),
  );
  const me = useLoad(`me:${wallet}`, () => api<{ profile: Me }>("/api/me"));
  const rows = rules.data?.rules ?? [];
  const open = rows.filter((r) => r.state === "active" || r.state === "fired");
  const closed = rows.filter(
    (r) => r.state === "done" || r.state === "cancelled",
  );
  const gate = me.data?.profile.gate;
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,34rem)_1fr]">
      <div>
        <NewRule wallet={wallet} />
        {gate?.enabled && gate.ruleLimit !== null ? (
          <p className="mt-3 max-w-xl text-sm text-faded">
            You can keep {gate.ruleLimit} exit rules at a time. Holding the
            project token removes the limit.
          </p>
        ) : null}
      </div>
      <section aria-labelledby="rules-title">
        <h2 id="rules-title" className="mb-3 text-xl font-semibold">
          Your rules
        </h2>
        {rules.error ? <Note tone="error">{rules.error}</Note> : null}
        {rules.data && rows.length === 0 ? (
          <p className="text-faded">
            No rules yet. A rule watches a price and tells you when to take
            profit.
          </p>
        ) : null}
        <ul className="grid gap-6">
          {open.map((rule) => (
            <RuleSheet key={rule.id} rule={rule} />
          ))}
        </ul>
        {closed.length > 0 ? (
          <>
            <h3 className="mt-8 mb-3 text-sm font-semibold">Finished</h3>
            <ul className="grid gap-6">
              {closed.map((rule) => (
                <RuleSheet key={rule.id} rule={rule} />
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}

export function RulesView() {
  return (
    <NeedWallet what="set exit rules">
      {(wallet) => <Loaded wallet={wallet} />}
    </NeedWallet>
  );
}
