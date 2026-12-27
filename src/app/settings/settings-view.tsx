"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtUsd } from "@/domain/format";
import { api, messageOf } from "@/ui/api";
import { Btn, Line, Note, Rule, Sheet } from "@/ui/kit";
import { NeedWallet } from "@/ui/need-wallet";
import { refreshAll } from "@/ui/refresh";
import type { Me } from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

function ProfileForm({ me }: { me: Me }) {
  const [handle, setHandle] = useState(me.handle ?? "");
  const [isPublic, setIsPublic] = useState(me.isPublic);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setHandle(me.handle ?? "");
    setIsPublic(me.isPublic);
  }, [me.handle, me.isPublic]);

  async function save() {
    setWorking(true);
    setProblem(null);
    setSaved(false);
    try {
      await api("/api/me", {
        ...(handle.trim() ? { handle: handle.trim() } : {}),
        isPublic,
      });
      setSaved(true);
    } catch (cause) {
      setProblem(`${messageOf(cause)} Nothing changed.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  return (
    <Sheet>
      <h2 className="text-lg font-semibold">Public profile</h2>
      <label htmlFor="handle" className="mt-3 mb-1 block text-sm font-semibold">
        Handle
      </label>
      <div className="flex items-center gap-1">
        <span className="num text-lg" aria-hidden="true">
          @
        </span>
        <input
          id="handle"
          value={handle}
          onChange={(event) => setHandle(event.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="handle-note"
          className="num min-h-11 w-full border border-ink/60 bg-paper px-3"
        />
      </div>
      <p id="handle-note" className="mt-1 text-xs text-faded">
        3 to 20 lowercase letters, numbers or underscores.
      </p>
      <label
        htmlFor="is-public"
        className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 text-sm"
      >
        <input
          id="is-public"
          type="checkbox"
          checked={isPublic}
          onChange={(event) => setIsPublic(event.target.checked)}
          className="h-5 w-5 accent-[var(--ink)]"
        />
        Show my handle on the leaderboard and give me a public page
      </label>
      <p className="text-xs text-faded">
        Public shows your handle, your score, the receipts you share and the
        shape of your exit rules. Your wallet address, balances and trades stay
        private. Off, you are listed as a private trader.
      </p>
      <div className="mt-3 space-y-2" aria-live="polite">
        {problem ? <Note tone="error">{problem}</Note> : null}
        {saved ? (
          <Note>
            Saved.
            {me.isPublic && me.handle ? (
              <>
                {" "}
                Your page is{" "}
                <Link
                  href={`/u/${me.handle}`}
                  className="num underline underline-offset-4"
                >
                  /u/{me.handle}
                </Link>
                .
              </>
            ) : null}
          </Note>
        ) : null}
      </div>
      <Btn className="mt-3" onClick={save} disabled={working}>
        {working ? "Saving" : "Save the profile"}
      </Btn>
    </Sheet>
  );
}

function TelegramForm({ me }: { me: Me }) {
  const { config } = useWallet();
  const [chatId, setChatId] = useState(me.telegramChatId ?? "");
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function save(next: string) {
    setWorking(true);
    setProblem(null);
    setSaved(null);
    try {
      await api("/api/settings/telegram", { chatId: next });
      setSaved(
        next
          ? config?.telegram
            ? "Saved. A test message was sent to that chat."
            : "Saved. Demo mode sends no real message."
          : "Telegram alerts are off. Alerts still show in the app.",
      );
      if (!next) setChatId("");
    } catch (cause) {
      setProblem(`${messageOf(cause)} Nothing changed.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  return (
    <Sheet>
      <h2 className="text-lg font-semibold">Telegram alerts</h2>
      <p className="mt-1 text-sm text-faded">
        When an exit rule fires, Realized can message you on Telegram. The alert
        always shows in the app as well.
      </p>
      {config && !config.telegram ? (
        <div className="mt-2">
          <Note>
            {config.fakes
              ? "Demo mode: no real message is sent. The demo accepts any chat id."
              : "Telegram is not set up on this server yet, so alerts show in the app only."}
          </Note>
        </div>
      ) : null}
      <label
        htmlFor="chat-id"
        className="mt-3 mb-1 block text-sm font-semibold"
      >
        Telegram chat id
      </label>
      <input
        id="chat-id"
        inputMode="numeric"
        value={chatId}
        onChange={(event) => setChatId(event.target.value)}
        autoComplete="off"
        aria-describedby="chat-note"
        className="num min-h-11 w-full border border-ink/60 bg-paper px-3"
      />
      <p id="chat-note" className="mt-1 text-xs text-faded">
        A number. Start a chat with the Realized bot first, then send it /start
        to see your id.
      </p>
      <div className="mt-3 space-y-2" aria-live="polite">
        {problem ? <Note tone="error">{problem}</Note> : null}
        {saved ? <Note>{saved}</Note> : null}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn
          onClick={() => save(chatId.trim())}
          disabled={working || !chatId.trim()}
        >
          {working ? "Saving" : "Save and send a test"}
        </Btn>
        {me.telegramChatId ? (
          <Btn tone="quiet" onClick={() => save("")} disabled={working}>
            Turn Telegram alerts off
          </Btn>
        ) : null}
      </div>
    </Sheet>
  );
}

function Loaded({ wallet }: { wallet: string }) {
  const { data, error } = useLoad(`me:${wallet}`, () =>
    api<{ profile: Me }>("/api/me"),
  );
  if (error && !data) return <Note tone="error">{error}</Note>;
  if (!data) return <p className="text-faded">Loading your settings.</p>;
  const me = data.profile;
  return (
    <div className="grid items-start gap-8 lg:grid-cols-2">
      <div className="space-y-8">
        <ProfileForm me={me} />
        <TelegramForm me={me} />
      </div>
      <Sheet torn>
        <h2 className="num text-sm font-semibold">Your numbers, in USD</h2>
        <Rule />
        <Line label="Profit from eligible sales">
          {fmtUsd(me.realizedProfit)}
        </Line>
        <Line label="Of that, on the virtual card and not spent">
          {fmtUsd(me.profitOnCard)}
        </Line>
        <Line label="Profit spent this week">{fmtUsd(me.spentProfitWeek)}</Line>
        <Line label="Profit spent, all time" strong accent>
          {fmtUsd(me.spentProfit)}
        </Line>
        <Rule />
        <Line label="Rank this week">
          {me.rankWeek === null ? "–" : `#${me.rankWeek}`}
        </Line>
        <Line label="Rank, all time">
          {me.rank === null ? "–" : `#${me.rank}`}
        </Line>
        <Rule />
        <p className="num break-all text-xs text-faded">Wallet {me.wallet}</p>
        {me.gate.enabled ? (
          <p className="mt-2 text-sm">
            {me.gate.holder
              ? "You hold the project token: no limit on exit rules, and you can copy exits."
              : `You don't hold the project token: up to ${me.gate.ruleLimit} exit rules at a time.`}
          </p>
        ) : null}
      </Sheet>
    </div>
  );
}

export function SettingsView() {
  return (
    <NeedWallet what="change your settings">
      {(wallet) => <Loaded wallet={wallet} />}
    </NeedWallet>
  );
}
