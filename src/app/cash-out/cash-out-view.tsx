"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { fmtDate, fmtTokens, fmtUsd } from "@/domain/format";
import {
  formatDecimal,
  parseTokenDecimal,
  parseUsd,
  parseUsdUnits,
  type Usd,
} from "@/domain/money";
import { paymentCost } from "@/domain/pricing";
import { unitsToText } from "@/ui/amount";
import { api, mayHaveHappened, messageOf } from "@/ui/api";
import { Art } from "@/ui/art";
import { Btn, BtnLink, cx, Line, Note, Sheet } from "@/ui/kit";
import { NeedWallet } from "@/ui/need-wallet";
import { Qr } from "@/ui/qr";
import { refreshAll } from "@/ui/refresh";
import { OpenSweeps } from "@/ui/sweeps";
import type {
  CardOption,
  CashOutQuote,
  Rule as ExitRule,
  Portfolio,
  Quote,
  Sale,
  Settlement,
  Sweep,
} from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

type Built = { transaction: string; fingerprint: string };
type Stage = "todo" | "now" | "done" | "stopped";

/** One numbered step with its state in words, never colour alone. */
function Step({
  number,
  title,
  stage,
  children,
}: {
  number: number;
  title: string;
  stage: Stage;
  children?: React.ReactNode;
}) {
  const word = {
    todo: "Not started",
    now: "In progress",
    done: "Done",
    stopped: "Stopped",
  }[stage];
  return (
    <li
      className={cx(
        "border-t border-line py-4 first:border-t-0",
        stage === "todo" && "text-faded",
      )}
    >
      <div className="flex items-baseline gap-3">
        <span
          aria-hidden="true"
          className={cx(
            "num flex h-7 w-7 shrink-0 items-center justify-center self-center rounded-lg border text-sm font-semibold",
            stage === "done"
              ? "border-up bg-up text-void"
              : stage === "now"
                ? "border-accent bg-glow text-white shadow-[0_0_18px_-2px_#5b9bff]"
                : "border-line",
          )}
        >
          {number}
        </span>
        <h2 className="text-lg font-semibold">
          <span className="sr-only">Step {number}: </span>
          {title}
        </h2>
        <span className="num ml-auto text-xs">{word}</span>
      </div>
      {children ? <div className="mt-3 sm:pl-10">{children}</div> : null}
    </li>
  );
}

/* ---------- step 1, before a cash-out exists ---------- */

function saleResult({ result, eligible }: Sale) {
  if (result === null) return "Cost unknown, does not score";
  const gain = BigInt(result);
  if (gain < 0n) return `Loss ${fmtUsd(-gain)} USD, does not score`;
  return `Profit ${fmtUsd(result, { sign: true })} USD${eligible && gain > 0n ? "" : ", does not score"}`;
}

/** Sales from the trade page. Choosing one goes straight to step 2. */
function PastSales({
  sales,
  onStarted,
  onProblem,
}: {
  sales: Sale[];
  onStarted: (sweepId: string, problem: string | null) => void;
  onProblem: (problem: string | null) => void;
}) {
  const [working, setWorking] = useState<string | null>(null);

  async function use(sale: Sale) {
    setWorking(sale.id);
    onProblem(null);
    try {
      const { sweep } = await api<{ sweep: Sweep }>("/api/sweeps", {
        tradeId: sale.id,
      });
      onStarted(sweep.id, null);
    } catch (cause) {
      onProblem(messageOf(cause));
      setWorking(null);
      refreshAll();
    }
  }

  return (
    <>
      <h3 className="text-sm font-semibold">Use a sale you already made</h3>
      <ul className="mt-2 max-h-80 overflow-y-auto">
        {sales.map((sale) => (
          <li
            key={sale.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line py-3"
          >
            <span className="text-sm">
              <span className="num block">
                {fmtTokens(sale.tokenAmount, sale.decimals)} {sale.symbol} for{" "}
                {fmtUsd(sale.usdcAmount)} USDC
              </span>
              <span className="block">{saleResult(sale)}</span>
              <span className="block text-xs text-faded">
                {fmtDate(sale.createdAt, "time")}
              </span>
            </span>
            <Btn
              tone="quiet"
              disabled={working !== null}
              onClick={() => use(sale)}
            >
              {working === sale.id ? "Opening" : "Use this sale"}
              <span className="sr-only">
                {" "}
                of {fmtTokens(sale.tokenAmount, sale.decimals)} {sale.symbol}
              </span>
            </Btn>
          </li>
        ))}
      </ul>
    </>
  );
}

function StartForm({
  wallet,
  onStarted,
}: {
  wallet: string;
  onStarted: (sweepId: string, problem: string | null) => void;
}) {
  const params = useSearchParams();
  const { signTransaction } = useWallet();
  const ruleId = params.get("rule");
  const portfolio = useLoad(`portfolio:${wallet}`, () =>
    api<Portfolio>("/api/portfolio"),
  );
  const past = useLoad(`sales:${wallet}`, () =>
    api<{ sales: Sale[] }>("/api/sweeps"),
  );
  const [pastProblem, setPastProblem] = useState<string | null>(null);
  const rules = useLoad(ruleId ? `rules:${wallet}` : null, () =>
    api<{ rules: ExitRule[] }>("/api/rules"),
  );
  const rule = rules.data?.rules.find((r) => r.id === ruleId) ?? null;

  const positions = portfolio.data?.positions ?? [];
  const [mint, setMint] = useState(params.get("mint") ?? "");
  const [text, setText] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  // An exit rule that fired names the token and the share to sell.
  useEffect(() => {
    if (!rule) return;
    setMint(rule.mint);
    setText(unitsToText(BigInt(rule.sellAmount), rule.decimals));
  }, [rule]);
  useEffect(() => {
    if (!mint && positions.length > 0) setMint(positions[0].mint);
  }, [mint, positions]);

  const position = positions.find((p) => p.mint === mint) ?? null;
  let units: string | null = null;
  let typo: string | null = null;
  if (position && text.trim() !== "") {
    try {
      const parsed = parseTokenDecimal(text.trim(), position.decimals);
      if (parsed <= 0n) typo = "Enter an amount above zero.";
      else units = parsed.toString();
    } catch {
      typo = "Enter a number, like 250 or 2.5.";
    }
  }

  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (!units || !mint) return;
    let live = true;
    const timer = setTimeout(() => {
      api<Quote>("/api/trades/quote", {
        wallet,
        mint,
        side: "sell",
        amount: units,
      })
        .then((next) => live && setQuote(next))
        .catch((cause) => live && setProblem(messageOf(cause)));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [wallet, mint, units]);

  async function start() {
    if (!units) return;
    let sweepId: string | null = null;
    let failure: string | null = null;
    try {
      setWorking("Building the sale");
      const started = await api<{ sweep: Sweep } & Built>("/api/sweeps", {
        wallet,
        mint,
        amount: units,
        ...(rule ? { ruleId: rule.id } : {}),
      });
      sweepId = started.sweep.id;
      failure = await signAndSell(
        started.sweep.id,
        started,
        signTransaction,
        setWorking,
      );
    } catch (cause) {
      failure = `${messageOf(cause)} Nothing was sold.`;
    } finally {
      setWorking(null);
      refreshAll();
    }
    if (sweepId) onStarted(sweepId, failure);
    else setProblem(failure);
  }

  if (portfolio.error) return <Note tone="error">{portfolio.error}</Note>;
  if (!portfolio.data || past.loading)
    return <p className="text-faded">Loading your positions.</p>;
  const sales = past.data?.sales ?? [];
  // Without this, a trader who sold everything reads that there is nothing here.
  const pastSales = past.data ? (
    sales.length > 0 && (
      <PastSales
        sales={sales}
        onStarted={onStarted}
        onProblem={setPastProblem}
      />
    )
  ) : (
    <Note tone="error">
      We could not load the sales you already made. {past.error}
    </Note>
  );
  // Kept here, because the sale it is about may leave the list.
  const pastNote = pastProblem ? (
    <div className="mb-4">
      <Note tone="error">{pastProblem}</Note>
    </div>
  ) : null;
  if (positions.length === 0 && pastSales) {
    return (
      <Sheet lit>
        <ol>
          <Step number={1} title="Sell a token" stage="now">
            {pastNote}
            {pastSales}
          </Step>
          <Step number={2} title="Load your virtual card" stage="todo" />
        </ol>
      </Sheet>
    );
  }
  if (positions.length === 0) {
    return (
      <Sheet className="max-w-md">
        {pastNote}
        <p className="mb-4">You hold no tokens to cash out. Buy one first.</p>
        <BtnLink href="/trade">Find a token</BtnLink>
      </Sheet>
    );
  }

  return (
    <Sheet lit>
      <ol>
        <Step number={1} title="Sell a token" stage="now">
          {pastNote}
          {pastSales ? (
            <div className="mb-5 border-b border-line pb-5">{pastSales}</div>
          ) : null}
          {sales.length > 0 ? (
            <h3 className="mb-3 text-sm font-semibold">Or sell now</h3>
          ) : null}
          {rule ? (
            <div className="mb-3">
              <Note>
                Your exit rule fired: sell {rule.shareBps / 100}% of your{" "}
                {rule.symbol} {rule.trigger}. The amount is filled in. You can
                change it.
              </Note>
            </div>
          ) : null}
          <label
            htmlFor="cash-token"
            className="mb-1 block text-sm font-semibold"
          >
            Token
          </label>
          <select
            id="cash-token"
            value={mint}
            onChange={(event) => {
              setMint(event.target.value);
              setText("");
            }}
            className="num min-h-11 w-full field px-3"
          >
            {positions.map((p) => (
              <option key={p.mint} value={p.mint}>
                {p.symbol}: you hold {fmtTokens(p.balance, p.decimals)}
              </option>
            ))}
          </select>

          <label
            htmlFor="cash-amount"
            className="mt-4 mb-1 block text-sm font-semibold"
          >
            Amount to sell{position ? `, in ${position.symbol}` : ""}
          </label>
          <input
            id="cash-amount"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="0"
            className="num min-h-11 w-full field px-3 text-right text-lg placeholder:text-faded"
          />
          {position ? (
            <div className="mt-2 flex gap-2">
              {[25, 50, 100].map((percent) => (
                <Btn
                  key={percent}
                  tone="quiet"
                  className="flex-1"
                  onClick={() =>
                    setText(
                      unitsToText(
                        (BigInt(position.balance) * BigInt(percent)) / 100n,
                        position.decimals,
                      ),
                    )
                  }
                >
                  {percent}%
                </Btn>
              ))}
            </div>
          ) : null}

          <div aria-live="polite" className="mt-3">
            {quote ? (
              <>
                <Line label="You get, about" strong>
                  {fmtUsd(quote.amountOut)} USDC
                </Line>
                <Line label="At least">{fmtUsd(quote.minAmountOut)} USDC</Line>
                <Line label="Fee, already taken out">
                  {fmtUsd(quote.feeOut)} USDC
                </Line>
              </>
            ) : (
              <p className="py-1 text-sm text-faded">
                {typo ??
                  problem ??
                  "Enter an amount to see what the sale brings in."}
              </p>
            )}
          </div>
          {quote && problem ? (
            <div className="mt-2">
              <Note tone="error">{problem}</Note>
            </div>
          ) : null}
          <Btn
            tone="glow"
            className="mt-3 w-full"
            disabled={!quote || working !== null}
            onClick={start}
          >
            {working ?? "Sell and go to step 2"}
          </Btn>
        </Step>
        <Step number={2} title="Load your virtual card" stage="todo" />
      </ol>
    </Sheet>
  );
}

/** Signs a built sale and submits it. Returns what went wrong, or null. */
async function signAndSell(
  sweepId: string,
  built: Built,
  signTransaction: (transaction: string) => Promise<string>,
  say: (text: string) => void,
): Promise<string | null> {
  let sent = false;
  try {
    say("Waiting for your signature");
    const signedTransaction = await signTransaction(built.transaction);
    say("Sending the sale");
    sent = true;
    const { settlement } = await api<{ settlement: Settlement }>(
      `/api/sweeps/${sweepId}/sell`,
      {
        fingerprint: built.fingerprint,
        signedTransaction,
      },
    );
    if (settlement.status === "failed") {
      return `The sale failed on the network (${settlement.error}). Nothing was sold.`;
    }
    return null;
  } catch (cause) {
    return sent && mayHaveHappened(cause)
      ? "We lost the answer after sending the sale, so it may have gone through. Check your positions before you sell again."
      : `${messageOf(cause)} Nothing was sold.`;
  }
}

/* ---------- a cash-out that exists ---------- */

// Preserve sub-cent USDC in payment instructions. A truncated transfer can underpay.
function exact(value: string | bigint | null) {
  return value !== null && BigInt(value) % 10_000n !== 0n
    ? formatDecimal(BigInt(value), 6)
    : fmtUsd(value);
}

function cardPrices({ prices }: CardOption) {
  return {
    cardIssue: parseUsdUnits(prices.cardIssue),
    topupFeePpm: BigInt(prices.topupFeePpm),
    topupFixedFee: parseUsdUnits(prices.topupFixedFee),
    topupMin: parseUsdUnits(prices.topupMin),
    firstTopupMin: parseUsdUnits(prices.firstTopupMin),
  };
}

function minimumCost(option: CardOption, first: boolean) {
  return paymentCost(cardPrices(option), parseUsdUnits(option.minLoad), first);
}

function LoadForm({
  sweep,
  quote,
  onDone,
}: {
  sweep: Sweep;
  quote: CashOutQuote;
  onDone: (error?: string) => void;
}) {
  const [cardType, setCardType] = useState<"standard" | "online">(
    quote.cardType,
  );
  const option = quote.options[cardType] ?? quote.options[quote.cardType];
  const most = option?.maxLoad ?? null;
  const [text, setText] = useState(most ? unitsToText(BigInt(most), 6) : "");
  const [phone, setPhone] = useState("");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const cards = Object.values(quote.options);
  const none = cards.every((card) => card.maxLoad === null);

  if (none || !option) {
    return (
      <>
        <Note>
          The sale brought in {exact(quote.proceeds)} USDC. The available
          balance from this sale cannot cover the minimum load and fees. No
          transfer was made.
          {Object.entries(quote.options).map(([type, card]) => (
            <span key={type} className="mt-2 block">
              {type === "online" ? "Online" : "Standard"} virtual card ·{" "}
              {exact(card.minLoad)} USD minimum load · about{" "}
              {exact(minimumCost(card, quote.first))} USDC including Vibed fees.
            </span>
          ))}
        </Note>
        <Btn
          tone="quiet"
          className="mt-3"
          onClick={() =>
            api(`/api/sweeps/${sweep.id}/keep`, {}).then(
              () => onDone(),
              (e) => onDone(messageOf(e)),
            )
          }
        >
          Keep the USDC and close
        </Btn>
      </>
    );
  }

  const prices = cardPrices(option);
  const issue = quote.first ? prices.cardIssue : 0n;
  const rate = formatDecimal(prices.topupFeePpm, 4);
  let amount: Usd | null = null;
  let typo: string | null = null;
  const input = text.trim();
  if (input !== "") {
    if (/^\d{1,9}(?:\.\d{1,6})?$/.test(input)) amount = parseUsd(input);
    else typo = "Use up to 9 digits and 6 decimal places, like 50.25.";
  }
  if (amount !== null && amount < BigInt(option.minLoad)) {
    typo = `The smallest load is ${exact(option.minLoad)} USD.`;
  } else if (amount !== null && most !== null && amount > BigInt(most)) {
    typo = `The most this sale can load is ${exact(most)} USD.`;
  }
  const valid = amount !== null && typo === null && most !== null;
  const cost =
    valid && amount !== null ? paymentCost(prices, amount, quote.first) : null;
  const needsPhone = quote.first && cardType === "standard" && most !== null;
  const phoneOk = /^\+[1-9]\d{6,14}$/.test(phone.trim());

  async function pay() {
    if (amount === null) return;
    setWorking(true);
    setProblem(null);
    try {
      await api(`/api/sweeps/${sweep.id}/pay`, {
        loadAmount: amount.toString(),
        ...(quote.first ? { cardType } : {}),
        ...(needsPhone ? { phone: phone.trim() } : {}),
      });
      onDone();
    } catch (cause) {
      setProblem(`${messageOf(cause)} No money moved.`);
    } finally {
      setWorking(false);
    }
  }

  return (
    <>
      {quote.first ? (
        <fieldset className="mb-4">
          <legend className="mb-1 text-sm font-semibold">
            This is your first load, so it orders your virtual card
          </legend>
          {(
            [
              [
                "standard",
                "Standard virtual card",
                "Works online and in Apple Pay and Google Pay. Needs your mobile number.",
              ],
              [
                "online",
                "Online virtual card",
                "Works online only. No mobile number.",
              ],
            ] as const
          ).map(([value, name, detail]) => (
            <label
              key={value}
              className={cx(
                "mt-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border p-3",
                cardType === value
                  ? "border-accent/50 bg-accent/5"
                  : "border-line hover:bg-ink/5",
              )}
            >
              <input
                type="radio"
                name="card-type"
                value={value}
                checked={cardType === value}
                onChange={() => {
                  setCardType(value);
                  const next = quote.options[value]?.maxLoad;
                  setText(next ? unitsToText(BigInt(next), 6) : "");
                }}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block text-sm font-semibold">{name}</span>
                <span className="block text-sm text-faded">{detail}</span>
                {quote.options[value] ? (
                  <span className="mt-1 block text-xs text-accent">
                    {exact(quote.options[value].minLoad)} USD minimum load ·
                    about {exact(minimumCost(quote.options[value], true))} USDC
                    total at minimum
                  </span>
                ) : null}
              </span>
            </label>
          ))}
          <p className="mt-1 text-xs text-faded">
            Minimum estimates include the one-time issue fee and Vibed load
            fees.
          </p>
        </fieldset>
      ) : null}

      {needsPhone ? (
        <div className="mb-4">
          <label
            htmlFor="card-phone"
            className="mb-1 block text-sm font-semibold"
          >
            Mobile number, with country code
          </label>
          <input
            id="card-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+14155550100"
            aria-describedby="card-phone-note"
            className="num min-h-11 w-full field px-3 placeholder:text-faded"
          />
          <p id="card-phone-note" className="mt-1 text-xs text-faded">
            Vibed uses it for the virtual card&rsquo;s security codes. Realized
            passes it on and does not keep it.
          </p>
        </div>
      ) : null}

      <label htmlFor="load-amount" className="mb-1 block text-sm font-semibold">
        Amount to load, in USD
      </label>
      <input
        id="load-amount"
        disabled={most === null || working}
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-describedby="load-range load-estimate"
        aria-invalid={typo !== null}
        className="num min-h-11 w-full field px-3 text-right text-lg"
      />
      <p id="load-range" className="num mt-1 text-right text-xs text-faded">
        {most === null
          ? "This option exceeds the available USDC. Choose another virtual card."
          : `From ${exact(option.minLoad)} to ${exact(most)} USD`}
      </p>

      <div
        id="load-estimate"
        aria-live="polite"
        className="mt-3 rounded-2xl border border-line bg-void/50 p-3 [&>div]:flex-wrap [&>div]:gap-y-0 [&>div>span:last-child]:ml-auto"
      >
        {valid && amount !== null && cost !== null ? (
          <>
            <Line label="Virtual card load">{exact(amount)} USD</Line>
            {quote.first ? (
              <Line label="One-time issue fee">{exact(issue)} USDC</Line>
            ) : null}
            <Line label={`Load fee · ${rate}%`}>
              {exact(cost - amount - issue - prices.topupFixedFee)} USDC
            </Line>
            {prices.topupFixedFee > 0n ? (
              <Line label="Fixed load fee">
                {exact(prices.topupFixedFee)} USDC
              </Line>
            ) : null}
            <hr className="my-2 border-line" />
            <Line label="Total Vibed fees">{exact(cost - amount)} USDC</Line>
            <Line label="You pay, about" strong accent>
              {exact(cost)} USDC
            </Line>
          </>
        ) : (
          <p className="py-1 text-sm text-faded">
            {most === null
              ? "No payment available."
              : (typo ?? "Enter the amount to load.")}
          </p>
        )}
      </div>
      <p className="mt-2 text-xs text-faded">
        The estimate rounds up to the next cent when needed. It excludes any
        partner fee and the Solana network fee. Review the exact USDC total
        before approving the transfer.
      </p>
      {problem ? (
        <div className="mt-2">
          <Note tone="error">{problem}</Note>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn
          tone="glow"
          className="grow"
          disabled={!valid || working || (needsPhone && !phoneOk)}
          onClick={pay}
        >
          {working ? "Creating the payment" : "Create the payment"}
        </Btn>
        <Btn
          tone="quiet"
          disabled={working}
          onClick={() =>
            api(`/api/sweeps/${sweep.id}/keep`, {}).then(
              () => onDone(),
              (e) => onDone(messageOf(e)),
            )
          }
        >
          Keep the USDC instead
        </Btn>
      </div>
    </>
  );
}

function PayPanel({
  sweep,
  onDone,
}: {
  sweep: Sweep;
  onDone: (error?: string) => void;
}) {
  const { config } = useWallet();
  const [working, setWorking] = useState(false);

  async function demoPay() {
    setWorking(true);
    try {
      const { signature } = await api<{ signature: string }>("/api/dev/pay", {
        sweepId: sweep.id,
      });
      // The payment may already be complete. Then there is nothing left to record.
      await api(`/api/sweeps/${sweep.id}/transfer`, { signature }).catch(
        () => {},
      );
      onDone();
    } catch (cause) {
      onDone(`${messageOf(cause)} No money moved.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  return (
    <>
      <div className="[&>div]:flex-wrap [&>div]:gap-y-0 [&>div>span:last-child]:ml-auto">
        <Line label="Virtual card load">{exact(sweep.loadAmount)} USD</Line>
        {sweep.payAmount !== null && sweep.loadAmount !== null ? (
          <Line label="Total fees">
            {exact(BigInt(sweep.payAmount) - BigInt(sweep.loadAmount))} USDC
          </Line>
        ) : null}
        <Line label="Send exactly" strong accent>
          {exact(sweep.payAmount)} USDC
        </Line>
      </div>
      <p className="my-2 text-xs text-faded">
        The total includes any partner fee. The Solana network fee is separate.
      </p>
      {sweep.payAmount &&
      sweep.soldProceeds &&
      BigInt(sweep.payAmount) > BigInt(sweep.soldProceeds) ? (
        <Note>
          This payment needs{" "}
          {exact(BigInt(sweep.payAmount) - BigInt(sweep.soldProceeds))} USDC
          beyond the sale proceeds. Check your wallet balance before sending.
        </Note>
      ) : null}
      {sweep.paymentExpiresAt ? (
        <Line label="Pay before">
          {fmtDate(sweep.paymentExpiresAt, "time")}
        </Line>
      ) : null}
      <p className="mt-2 text-sm">To this address, on Solana:</p>
      <p className="num break-all text-sm">{sweep.payAddress}</p>

      {config?.fakes ? (
        <Btn
          tone="glow"
          className="mt-4 w-full"
          disabled={working}
          onClick={demoPay}
        >
          {working ? "Sending" : "Pay from the demo wallet"}
        </Btn>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
          {sweep.pay?.solanaPayUrl ? (
            <Qr
              text={sweep.pay.solanaPayUrl}
              label="QR code that opens this payment in a wallet app"
            />
          ) : null}
          <div className="space-y-2">
            {sweep.pay?.solanaPayUrl ? (
              <a
                href={sweep.pay.solanaPayUrl}
                className="flex min-h-11 items-center btn-glow justify-center rounded-xl px-4 text-sm font-semibold"
              >
                Open in your wallet
              </a>
            ) : null}
            {sweep.pay?.checkoutUrl ? (
              <a
                href={sweep.pay.checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold"
              >
                Pay on Vibed&rsquo;s checkout page
              </a>
            ) : null}
            <p className="text-sm text-faded">
              Scan the code with a wallet app on your phone, or open it here.
              Your wallet shows the transfer and you approve it there. This page
              updates when the payment arrives.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/** Step two while the Cards key is a test key: nothing to pay, nothing to lose. */
function SandboxStop({
  sweep,
  onDone,
}: {
  sweep: Sweep;
  onDone: (error?: string) => void;
}) {
  const [working, setWorking] = useState(false);
  if (sweep.state === "paying") {
    return (
      <Note>
        Payments are off on this test site. Don&rsquo;t pay for this cash-out:
        real USDC would buy a test virtual card. The USDC from the sale stays in
        your wallet, and this payment expires by itself.
      </Note>
    );
  }
  if (sweep.state !== "sold") return null;
  return (
    <>
      <Note>
        Payments are off on this test site. The USDC from the sale is in your
        wallet, and it stays there.
      </Note>
      <Btn
        tone="glow"
        className="mt-3 w-full"
        disabled={working}
        onClick={() => {
          setWorking(true);
          api(`/api/sweeps/${sweep.id}/keep`, {}).then(
            () => onDone(),
            (e) => {
              setWorking(false);
              onDone(messageOf(e));
            },
          );
        }}
      >
        Keep the USDC
      </Btn>
    </>
  );
}

const ENDS: Partial<Record<Sweep["state"], (sweep: Sweep) => string>> = {
  abandoned: () =>
    "This cash-out was cancelled before the sale. Nothing was sold and no money moved.",
  kept: (sweep) =>
    sweep.failure === "left_unfinished"
      ? "This cash-out was left for a day after the sale, so it was closed. The USDC from the sale is in your wallet. Nothing went on the virtual card."
      : "You kept the USDC from this sale. It is in your wallet. Nothing went on the virtual card.",
  expired: () =>
    "The payment was not sent in time, so it expired. No money moved. The USDC from the sale is in your wallet. Start a new cash-out to load the virtual card.",
  underpaid: () =>
    "Less than the full amount arrived, so the virtual card was not loaded. Vibed holds what was sent. Contact Vibed support with the payment address above to get it back.",
  failed: (sweep) =>
    `The load failed${sweep.failure ? ` (${sweep.failure})` : ""}. The virtual card was not loaded. If your USDC left your wallet, Vibed refunds it. Contact Vibed support with the payment address.`,
};

function SweepSteps({
  wallet,
  sweepId,
  notice,
}: {
  wallet: string;
  sweepId: string;
  notice: string | null;
}) {
  const { signTransaction, config } = useWallet();
  const { data, error, reload } = useLoad(`sweep:${wallet}:${sweepId}`, () =>
    api<{ sweep: Sweep; quote: CashOutQuote | null }>(`/api/sweeps/${sweepId}`),
  );
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(notice);
  const state = data?.sweep.state;

  // While money is on its way, ask again every few seconds.
  useEffect(() => {
    if (state !== "paying" && state !== "loading" && state !== "quoted") return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [state, reload]);

  if (error && !data) {
    return (
      <div className="space-y-4">
        <Note tone="error">{error}</Note>
        <Link href="/cash-out" className="underline underline-offset-4">
          Start a new cash-out
        </Link>
      </div>
    );
  }
  if (!data) return <p className="text-faded">Loading the cash-out.</p>;
  const { sweep, quote } = data;
  const done = (failure?: string) => {
    setProblem(failure ?? null);
    refreshAll();
  };

  async function signAgain() {
    setProblem(null);
    try {
      setWorking("Building the sale");
      const built = await api<Built>(`/api/sweeps/${sweep.id}/rebuild`, {});
      setProblem(
        await signAndSell(sweep.id, built, signTransaction, setWorking),
      );
    } catch (cause) {
      setProblem(`${messageOf(cause)} Nothing was sold.`);
    } finally {
      setWorking(null);
      refreshAll();
    }
  }

  const sold = sweep.soldProceeds !== null;
  const stopped = sweep.state in ENDS;
  const one: Stage = sold
    ? "done"
    : sweep.state === "abandoned"
      ? "stopped"
      : "now";
  const two: Stage = !sold
    ? "todo"
    : sweep.state === "loaded"
      ? "done"
      : stopped
        ? "stopped"
        : "now";
  const tokens = `${fmtTokens(sweep.sellAmount, sweep.decimals)} ${sweep.symbol}`;

  return (
    <Sheet lit>
      <ol>
        <Step number={1} title={`Sell ${tokens}`} stage={one}>
          {sold ? (
            <>
              <Line label="Sold for">{fmtUsd(sweep.soldProceeds)} USDC</Line>
              <Line label="Profit on this sale, on paper">
                {fmtUsd(sweep.realizedProfit, { sign: true })} USD
              </Line>
            </>
          ) : sweep.selling ? (
            <output className="block text-sm">
              The sale was sent. Waiting for the network to confirm it.
            </output>
          ) : sweep.state === "quoted" ? (
            <>
              <p className="text-sm">
                We have no signed sale for this cash-out yet.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn
                  tone="glow"
                  className="grow"
                  disabled={working !== null}
                  onClick={signAgain}
                >
                  {working ?? "Sign the sale"}
                </Btn>
                <Btn
                  tone="quiet"
                  disabled={working !== null}
                  onClick={() =>
                    api(`/api/sweeps/${sweep.id}/abandon`, {}).then(
                      () => done(),
                      (e) => done(messageOf(e)),
                    )
                  }
                >
                  Cancel this cash-out
                </Btn>
              </div>
            </>
          ) : null}
        </Step>

        <Step number={2} title="Load your virtual card" stage={two}>
          {config?.sandbox ? <SandboxStop sweep={sweep} onDone={done} /> : null}
          {config && !config.sandbox && sweep.state === "sold" && quote ? (
            <LoadForm sweep={sweep} quote={quote} onDone={done} />
          ) : null}
          {config && !config.sandbox && sweep.state === "paying" ? (
            <PayPanel sweep={sweep} onDone={done} />
          ) : null}
          {sweep.state === "loading" ? (
            <Note>
              Your payment of {exact(sweep.payAmount)} USDC arrived. Vibed is
              loading the virtual card. This usually takes under a minute, and
              this page updates by itself.
            </Note>
          ) : null}
          {sweep.state === "loaded" ? (
            <>
              <Line label="On your virtual card" strong accent>
                {exact(sweep.loadedAmount ?? sweep.loadAmount)} USD
              </Line>
              <Line label="You paid">{exact(sweep.payAmount)} USDC</Line>
              <p className="mt-2 text-sm">
                {sweep.payer === "unverified"
                  ? "Done. We found no USDC transfer from your wallet for this payment, so the load counts as outside money. You can spend it, and it adds nothing to your score."
                  : "Done. The profit in this load scores when you spend it with the virtual card."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <BtnLink href="/card">Go to your virtual card</BtnLink>
                <BtnLink href="/cash-out" tone="quiet">
                  Cash out again
                </BtnLink>
              </div>
            </>
          ) : null}
        </Step>
      </ol>

      <div className="space-y-2" aria-live="polite">
        {ENDS[sweep.state] ? <Note>{ENDS[sweep.state]?.(sweep)}</Note> : null}
        {problem ? <Note tone="error">{problem}</Note> : null}
        {stopped ? (
          <BtnLink href="/cash-out" tone="quiet">
            Start a new cash-out
          </BtnLink>
        ) : null}
      </div>
    </Sheet>
  );
}

export function CashOutView() {
  const router = useRouter();
  const sweepId = useSearchParams().get("sweep");
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <NeedWallet what="cash out">
      {(wallet) => (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,38rem)_1fr]">
          <div>
            {sweepId ? (
              <>
                <SweepSteps
                  key={sweepId}
                  wallet={wallet}
                  sweepId={sweepId}
                  notice={notice}
                />
                <div className="mt-8">
                  <OpenSweeps wallet={wallet} except={sweepId} />
                </div>
              </>
            ) : (
              <>
                <OpenSweeps wallet={wallet} />
                <StartForm
                  wallet={wallet}
                  onStarted={(id, problem) => {
                    setNotice(problem);
                    router.replace(`/cash-out?sweep=${id}`);
                  }}
                />
              </>
            )}
          </div>
          <aside className="hidden text-center lg:block">
            <Art name="slab" className="floating mx-auto w-full max-w-md" />
            <p className="mx-auto max-w-[36ch] text-faded">
              The sale brings USDC to your wallet. The load moves it to your
              virtual card. Realized never holds either.
            </p>
          </aside>
        </div>
      )}
    </NeedWallet>
  );
}
