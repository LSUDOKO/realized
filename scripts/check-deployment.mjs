/** Read-only smoke test. Never sign in, request a quote or print response bodies. */
const target = new URL(
  process.argv[2] ?? "https://realized.adoranto737.workers.dev",
);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
if (
  (!local && target.protocol !== "https:") ||
  target.username ||
  target.password
) {
  throw new Error("Use an HTTPS origin without credentials.");
}

const mint = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const tokenPath = `/api/tokens/${mint}`;
const priced = (token) =>
  /^\d+$/.test(token?.price) && BigInt(token.price) > 0n;
const wif = (token) => token?.mint === mint && priced(token);
const list = (items) => Array.isArray(items) && items.length > 0;

async function check(path, validate, status = 200) {
  let result = "unreachable";
  try {
    const response = await fetch(new URL(path, target.origin), {
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    result = `HTTP ${response.status}`;
    if (response.status === status) {
      const data = path.startsWith("/api/")
        ? await response.json()
        : await response.text();
      if (validate(data)) {
        console.log("PASS", path, result);
        return;
      }
      result += " unexpected or empty result";
    }
  } catch {
    result += " (check connectivity and response format)";
  }
  console.error("FAIL", path, result);
  process.exitCode = 1;
}

console.log("Checking", target.origin);
await check("/api/config", (data) => {
  console.log(
    "Simulation:",
    data.fakes,
    "Test Cards key:",
    data.sandbox,
    "Telegram configured:",
    data.telegram,
    "Token gate:",
    data.tokenGate,
  );
  return typeof data.fakes === "boolean" && (local || !data.fakes);
});
await check("/", (html) => html.includes('id="calculator"'));
await check(
  "/replay",
  (html) => html.includes("Receipt replay") && html.includes("Sample data"),
);
await check("/trade", (html) => html.includes("Realized"));
await check("/api/leaderboard", (data) => Array.isArray(data.rows));
await check("/api/public/receipts", (data) => Array.isArray(data.receipts));
await check("/api/auth/me", (data) => data.wallet === null);
await check("/api/card", (data) => Boolean(data.error), 401);
await check("/api/portfolio", (data) => Boolean(data.error), 401);
await check("/api/tokens", (data) => {
  console.log(
    "Token list age:",
    `${Math.round((Date.now() - data.asOf) / 1000)} s`,
    "Live feed failed:",
    data.stale,
  );
  return (
    list(data.tokens) &&
    data.tokens.some(priced) &&
    Number.isSafeInteger(data.asOf)
  );
});
await check(
  "/api/tokens/search?q=WIF",
  (data) => list(data.tokens) && data.tokens.some(wif),
);
await check(tokenPath, (data) => wif(data.token));
await check(
  `${tokenPath}/candles?tf=5m`,
  (data) =>
    list(data.candles) &&
    data.candles.some((bar) => Number.isFinite(bar.t) && bar.c > 0),
);
await check(
  `${tokenPath}/market`,
  (data) => list(data.trades) && list(data.holders),
);
await check("/status", (html) => html.includes("Service status"));
await check("/api/status", (data) => {
  console.log(
    "Terminal:",
    data.terminal,
    "WIF feeds:",
    data.feeds,
    "Cards:",
    data.cards,
    "Sandbox:",
    data.sandbox,
    "Solana:",
    data.slot > 0,
    "Database:",
    data.database,
  );
  return (
    (local || data.simulated === false) &&
    data.terminal === true &&
    data.feeds?.candles === true &&
    data.feeds.trades === true &&
    data.feeds.holders === true &&
    data.cards === true &&
    Number.isSafeInteger(data.slot) &&
    data.slot > 0 &&
    data.database === true
  );
});
