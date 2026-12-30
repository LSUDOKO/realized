import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { describeError } from "@/server/log";
import { getDeps } from "@/server/runtime";
import { completedRuns, SAMPLE } from "@/server/sandbox-run";
import { BtnLink, Note } from "@/ui/kit";
import { TryView } from "./try-view";

export const metadata: Metadata = {
  title: "Try it on Vibed’s sandbox",
  description:
    "Issue, load and spend a test virtual card through Vibed’s Cards API and watch the signed events arrive. No wallet and no money.",
};

/** Null when the database is down: the run itself will say so. */
async function status() {
  await connection();
  try {
    const deps = await getDeps();
    return {
      available: deps.sandbox !== null,
      fakes: deps.config.fakes,
      completed: await completedRuns(deps),
    };
  } catch (error) {
    console.error(`[try] status failed: ${describeError(error)}`);
    return { available: true, fakes: false, completed: null };
  }
}

async function Run() {
  const { available, fakes, completed } = await status();
  if (!available) {
    return (
      <div className="mt-4 space-y-4">
        <Note>
          This site runs on Vibed&rsquo;s live key, so there is no sandbox to
          try here.
        </Note>
        <BtnLink href="/replay">Replay a sample receipt</BtnLink>
      </div>
    );
  }
  return (
    <>
      <p className="mt-2 mb-5 text-sm text-faded">
        {fakes
          ? "Demo mode: a simulator stands in for Vibed’s sandbox here. The steps and the code are the same. No wallet, no money."
          : "The trade is a sample. The virtual card, its load, the purchase and the signed events come from Vibed’s sandbox. No wallet, no money."}
      </p>
      <TryView
        cost={SAMPLE.cost.toString()}
        proceeds={SAMPLE.proceeds.toString()}
        load={SAMPLE.load.toString()}
        purchase={SAMPLE.purchase.toString()}
        merchant={SAMPLE.merchant}
      />
      {completed ? (
        <p className="mt-4 text-sm text-faded">
          Completed sandbox runs so far: {completed}. They are tests, not
          traders, and count nowhere else.
        </p>
      ) : null}
    </>
  );
}

export default function TryPage() {
  return (
    <main>
      {/* No tall title: the whole run fits on one screen. */}
      <header>
        <h1 className="display text-4xl">Run a real sandbox virtual card</h1>
      </header>
      <Suspense fallback={<p className="text-faded">Loading.</p>}>
        <Run />
      </Suspense>
    </main>
  );
}
