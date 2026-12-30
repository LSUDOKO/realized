import { expect, type Route } from "@playwright/test";
import {
  buy,
  connect,
  doublePrice,
  expectAccessible,
  fund,
  shoot,
  test,
} from "./helpers";

test.describe("positions and cash-out", () => {
  test("asks for a wallet first", async ({ page }) => {
    await page.goto("/positions");
    await expect(
      page.getByText("Connect a wallet to see your positions."),
    ).toBeVisible();
    await page.goto("/cash-out");
    await expect(page.getByText("Connect a wallet to cash out.")).toBeVisible();
    await expectAccessible(page);
  });

  test("sells, loads the virtual card, and shows each state", async ({
    page,
  }, info) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "WIF", "200");
    await doublePrice(page);

    await page.getByRole("link", { name: "Positions" }).click();
    const position = page.locator(".sheet", { hasText: "dogwifhat" });
    await expect(position.getByText("Gain on paper, USD")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your trades" }),
    ).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-positions");

    // Step 1: sell.
    await position.getByRole("link", { name: "Cash out WIF" }).click();
    await expect(
      page.getByRole("heading", { name: "Step 1: Sell a token" }),
    ).toBeVisible();
    await page.getByLabel("Amount to sell, in WIF").fill("nope");
    await expect(
      page.getByText("Enter a number, like 250 or 2.5."),
    ).toBeVisible();
    await page.getByRole("button", { name: "50%" }).click();
    await expect(page.getByText("You get, about")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-cash-out-sell");
    await page.getByRole("button", { name: "Sell and go to step 2" }).click();

    // Step 2: load. The first load orders the card.
    await expect(page.getByText("Sold for")).toBeVisible();
    await expect(page).toHaveURL(/\/cash-out\?sweep=swp_/);
    await expect(
      page.getByText("This is your first load, so it orders your virtual card"),
    ).toBeVisible();
    const create = page.getByRole("button", { name: "Create the payment" });
    await expect(create).toBeDisabled();
    await page
      .getByLabel("Mobile number, with country code")
      .fill("+14155550100");
    await page.getByLabel("Amount to load, in USD").fill("1");
    await expect(page.getByText(/^The smallest load is /)).toBeVisible();
    await page.getByLabel("Amount to load, in USD").fill("100");
    await expect(page.getByText("You pay, about")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-cash-out-load");

    // Leaving and coming back resumes at the same step.
    await page.getByRole("link", { name: "Positions" }).click();
    await expect(
      page.getByRole("heading", { name: "Unfinished cash-outs" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Continue the WIF cash-out" }).click();
    await expect(page.getByText("Sold for")).toBeVisible();
    await page
      .getByLabel("Mobile number, with country code")
      .fill("+14155550100");
    await page.getByLabel("Amount to load, in USD").fill("100");
    await create.click();

    await expect(page.getByText("Send exactly")).toBeVisible();
    await expect(page.getByText("To this address, on Solana:")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-cash-out-pay");
    await page
      .getByRole("button", { name: "Pay from the demo wallet" })
      .click();

    await expect(
      page.getByText("On your virtual card", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("100.00 USD", { exact: true })).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-cash-out-loaded");
  });

  test("loads from a sale already made on the trade page", async ({
    page,
  }, info) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "WIF", "200");
    await doublePrice(page);

    // Sell everything, so no token is left to start a cash-out with.
    await page.getByRole("button", { name: "Sell", exact: true }).click();
    await page.getByRole("button", { name: "100%" }).click();
    await page.getByRole("button", { name: "Sell WIF" }).click();
    await expect(page.getByText(/^Sold [\d.,]+ WIF for/)).toBeVisible();

    await page.goto("/cash-out");
    await expect(
      page.getByRole("heading", { name: "Use a sale you already made" }),
    ).toBeVisible();
    await expect(page.getByText(/^Profit \+[\d.,]+ USD$/)).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "19-cash-out-past-sale");
    const choose = page.getByRole("button", {
      name: /^Use this sale of .*WIF/,
    });

    // Another tab took the sale first: the reason stays on the page.
    const headers = { origin: new URL(page.url()).origin };
    const { sales } = await (await page.request.get("/api/sweeps")).json();
    const taken = await page.request.post("/api/sweeps", {
      data: { tradeId: sales[0].id },
      headers,
    });
    const { sweep } = await taken.json();
    await choose.click();
    await expect(
      page.getByText("You hold no tokens to cash out. Buy one first."),
    ).toBeVisible();
    await expect(
      page.getByText("This sale already belongs to a cash-out."),
    ).toBeVisible();
    // Keeping the USDC gives the sale back.
    await page.request.post(`/api/sweeps/${sweep.id}/keep`, {
      data: {},
      headers,
    });
    await page.reload();

    await choose.focus();
    await page.keyboard.press("Enter");

    // Straight to step 2, with the sale's proceeds and profit.
    await expect(page).toHaveURL(/\/cash-out\?sweep=swp_/);
    await expect(page.getByText("Sold for")).toBeVisible();
    await page.getByRole("radio", { name: /Online virtual card/ }).check();
    await page.getByLabel("Amount to load, in USD").fill("100");
    await page.getByRole("button", { name: "Create the payment" }).click();
    await page
      .getByRole("button", { name: "Pay from the demo wallet" })
      .click();
    await expect(
      page.getByText(/The profit in this load scores when you spend it/),
    ).toBeVisible();

    // The sale is used, so the page is back to what it was before any sale.
    await page.getByRole("link", { name: "Cash out again" }).click();
    await expect(
      page.getByText("You hold no tokens to cash out. Buy one first."),
    ).toBeVisible();
  });

  test("keeps the USDC, and explains an expired payment", async ({ page }) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "JUP", "300");

    // Keep: sold, then not loaded.
    await page.goto("/cash-out");
    await expect(page.getByLabel("Token")).toContainText("JUP: you hold");
    await page.getByRole("button", { name: "25%" }).click();
    await page.getByRole("button", { name: "Sell and go to step 2" }).click();
    await page.getByRole("button", { name: "Keep the USDC instead" }).click();
    await expect(
      page.getByText("You kept the USDC from this sale."),
    ).toBeVisible();

    // Expired: a payment nobody sends.
    await page.getByRole("link", { name: "Start a new cash-out" }).click();
    await page.getByRole("button", { name: "25%" }).click();
    await page.getByRole("button", { name: "Sell and go to step 2" }).click();
    await page.getByRole("radio", { name: /Online virtual card/ }).check();
    await expect(page.getByText(/^From 5\.00 to /)).toBeVisible();
    await page.getByRole("button", { name: "Create the payment" }).click();
    await expect(page.getByText("Send exactly")).toBeVisible();
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: "Clock +1 day" }).click();
    await expect(
      page.getByText(/so it expired\. No money moved\./),
    ).toBeVisible();
  });

  test("a lost answer is not called a sale that failed", async ({ page }) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "WIF", "100");
    await page.goto("/cash-out");
    await page.getByRole("button", { name: "50%" }).click();
    // The answer to the signed sale never arrives.
    const lost = (route: Route) => route.abort();
    await page.route("**/sell", lost);
    await page.getByRole("button", { name: "Sell and go to step 2" }).click();
    await expect(page.getByText(/it may have gone through/)).toBeVisible();
    await expect(page.getByText(/Nothing was sold/)).toHaveCount(0);

    await page.unroute("**/sell", lost);
    await page.getByRole("button", { name: "Cancel this cash-out" }).click();
    await expect(
      page.getByText(/cancelled before the sale. Nothing was sold/),
    ).toBeVisible();
    await page.goto("/positions");
    await expect(
      page.getByRole("link", { name: "Cash out WIF" }),
    ).toBeVisible();
  });

  test("a sale on its way can't be signed a second time", async ({ page }) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "WIF", "100");
    await page.goto("/cash-out");
    await page.getByRole("button", { name: "50%" }).click();
    // A real network takes a few seconds. The demo one answers at once.
    await page.route("**/api/sweeps/*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      Object.assign(body.sweep, {
        state: "quoted",
        selling: true,
        soldProceeds: null,
      });
      await route.fulfill({ response, json: { ...body, quote: null } });
    });
    await page.getByRole("button", { name: "Sell and go to step 2" }).click();
    await expect(
      page.getByText(
        "The sale was sent. Waiting for the network to confirm it.",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign the sale" }),
    ).toHaveCount(0);
    await page.unrouteAll();
    await expect(page.getByText("Sold for")).toBeVisible();
  });
});
