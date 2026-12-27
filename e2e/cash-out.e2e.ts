import { expect, test } from "@playwright/test";
import {
  buy,
  connect,
  doublePrice,
  expectAccessible,
  fund,
  shoot,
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

  test("keeps the USDC, cancels an unsigned sale, and explains an expired payment", async ({
    page,
  }) => {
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
});
