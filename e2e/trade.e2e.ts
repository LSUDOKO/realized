import { expect } from "@playwright/test";
import { connect, expectAccessible, fund, shoot, test } from "./helpers";

test.describe("terminal pages", () => {
  test("lists tokens, searches, and warns about a thin token", async ({
    page,
  }, info) => {
    await page.goto("/trade");
    await expect(
      page.getByRole("heading", { level: 1, name: "Trade" }),
    ).toBeVisible();
    const rows = page.getByRole("row");
    await expect(rows.filter({ hasText: "WIF" })).toBeVisible();
    await expect(rows.filter({ hasText: "THIN" })).toContainText(
      "Profit from this token does not score.",
    );
    await expectAccessible(page);
    await shoot(page, info, "18-trade");

    await page.getByLabel("Find a token").fill("bonk");
    await expect(
      page.getByRole("heading", { name: 'Results for "bonk"' }),
    ).toBeVisible();
    await expect(rows.filter({ hasText: "BONK" })).toBeVisible();
    await expect(rows.filter({ hasText: "WIF" })).toHaveCount(0);

    await page.getByLabel("Find a token").fill("zzzz");
    await expect(page.getByText("No token matches.")).toBeVisible();
  });

  test("shows the quote and the fee, then buys and sells", async ({
    page,
  }, info) => {
    await page.goto("/trade");
    await page.getByRole("link", { name: /WIF/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("WIF");
    await expect(
      page.getByRole("img", { name: /WIF price, 5m candles/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "1h" }).click();
    await expect(
      page.getByRole("img", { name: /WIF price, 1h candles/ }),
    ).toBeVisible();

    // Everyone's trades and the largest holders, next to the chart.
    await expect(
      page.getByRole("heading", { name: "Latest trades" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Top holders" }),
    ).toBeVisible();

    // Signed out: the quote is promised, nothing can be bought.
    await expect(
      page.getByText(
        "The quote and the fee show here before you sign anything.",
      ),
    ).toBeVisible();

    await connect(page);
    await fund(page);
    await expect(page.getByText("You hold 1,000.00 USDC")).toBeVisible();

    await page.getByLabel("Spend, in USDC").fill("abc");
    await expect(
      page.getByText("Enter a number, like 25 or 25.50."),
    ).toBeVisible();
    await page.getByLabel("Spend, in USDC").fill("5000");
    await expect(
      page.getByText("This wallet does not hold that much USDC."),
    ).toBeVisible();

    await page.getByLabel("Spend, in USDC").fill("192");
    await expect(page.getByText("192.00 USDC")).toBeVisible();
    await expect(page.getByText("Fee, already taken out")).toBeVisible();
    await expect(page.getByText("At least")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "18-token");

    await page.getByRole("button", { name: "Buy WIF" }).click();
    await expect(
      page.getByText(/^Bought [\d.]+ WIF for 192\.00 USDC\.$/),
    ).toBeVisible();
    await expect(page.getByText("You hold 808.00 USDC")).toBeVisible();

    await page.getByRole("button", { name: "Sell", exact: true }).click();
    await page.getByRole("button", { name: "50%" }).click();
    await expect(page.getByText("You get, about")).toBeVisible();
    await page.getByRole("button", { name: "Sell WIF" }).click();
    await expect(
      page.getByText(/^Sold [\d.]+ WIF for [\d.]+ USDC\.$/),
    ).toBeVisible();
  });

  test("moves with the demo price, and explains an unknown token", async ({
    page,
  }) => {
    await page.goto("/trade");
    await page.getByRole("link", { name: /JUP/ }).click();
    // The list page stays mounted but hidden, so match this page's price only.
    const price = page.getByText(/^Price \$/);
    await expect(price).toBeVisible();
    const before = await price.innerText();
    await page.getByRole("button", { name: "Double it" }).click();
    await expect(price).not.toHaveText(before);
    await page.getByRole("button", { name: "Halve it" }).click();
    await expect(price).toHaveText(before);

    await page.goto("/trade/NotAToken1111111111111111111111111111111111");
    // Next keeps an alert of its own outside the page for screen readers.
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to all tokens" }),
    ).toBeVisible();
  });
});

test("recovers from a market outage and sorts tokens", async ({ page }) => {
  await page.route(
    "**/api/tokens",
    (route) => route.fulfill({ status: 500, json: { error: "server_error" } }),
    { times: 1 },
  );
  await page.goto("/trade");
  await page.getByRole("button", { name: "Retry market data" }).click();
  await expect(page.getByRole("link", { name: /^WIF/ })).toBeVisible();
  await page.getByLabel("Sort tokens").selectOption("losers");
  const rows = page.getByRole("row");
  const first = await rows.nth(1).innerText();
  await page.getByLabel("Sort tokens").selectOption("gainers");
  await expect(rows.nth(1)).not.toHaveText(first);
});
