/**
 * Walks one run of /try on a deployed site and prints what Vibed sent.
 * It makes one test virtual card on the sandbox and moves no money.
 */
const target = new URL(
  process.argv[2] ?? "https://realized.adoranto737.workers.dev",
);

async function call(path, method = "GET") {
  const response = await fetch(new URL(path, target.origin), {
    method,
    headers: method === "POST" ? { "Content-Type": "application/json" } : {},
    body: method === "POST" ? "{}" : undefined,
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`${path}: HTTP ${response.status} ${body.error}`);
  }
  return body.run;
}

async function until(id, state) {
  for (let tries = 0; tries < 60; tries += 1) {
    const run = await call(`/api/try/${id}`);
    if (run.state === state) return run;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`Still not "${state}" after 90 seconds.`);
}

const usd = (value) => (value === null ? "none" : Number(value) / 1e6);

try {
  const { id } = await call("/api/try", "POST");
  await call(`/api/try/${id}/pay`, "POST");
  await until(id, "loaded");
  await call(`/api/try/${id}/buy`, "POST");
  await until(id, "bought");
  // A late event of the same purchase may still be on its way.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const run = await call(`/api/try/${id}`);
  console.log(`Price ${usd(run.price)} USDC, loaded ${usd(run.loaded)} USD`);
  console.log("Vibed answered in ms:", run.calls);
  for (const event of run.events) {
    console.log(event.type, usd(event.amount), `after ${event.after} ms`);
  }
  const right =
    run.loaded === "80000000" &&
    run.spent === "30000000" &&
    run.credited === "15000000" &&
    run.creditedAfterRefund === "0";
  console.log(right ? "PASS" : "FAIL", `credited ${usd(run.credited)} USD`);
  if (!right) process.exitCode = 1;
} catch (error) {
  console.error("FAIL", error.message);
  process.exitCode = 1;
}
