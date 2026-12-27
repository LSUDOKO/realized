import { expect } from "@playwright/test";
import { buy, connect, doublePrice, fund, test } from "./helpers";

/** The whole product in one sitting, from an empty wallet to the leaderboard. */
test("from sign-in to the leaderboard", async ({ page, browser }, info) => {
  const handle = `trip_${info.project.name}_${info.repeatEachIndex}`;
  const desk = async (button: string) => {
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: button }).click();
  };
  const closeDesk = () =>
    page.getByRole("button", { name: "Close demo desk" }).click();

  // Sign in and buy.
  await page.goto("/");
  await connect(page);
  await fund(page);
  await buy(page, "WIF", "200");

  // Decide the exit before the price moves.
  await page.goto("/rules");
  await page.getByLabel("Multiple, like 2 for 2x").fill("1.5");
  await page.getByLabel("Share to sell, in percent").fill("50");
  await page.getByRole("button", { name: "Save the rule" }).click();
  await expect(page.getByText(/^Saved: sell 50% of your WIF/)).toBeVisible();

  // The price rises and the rule fires.
  await page.goto("/trade");
  await page.getByRole("link", { name: /^WIF/ }).click();
  await doublePrice(page);
  await desk("Run the tick");
  await expect(page.getByText("The tick ran")).toBeVisible();
  await closeDesk();
  await page.goto("/rules");
  await expect(page.getByText("Fired. Waiting for you to sell")).toBeVisible();

  // Cash out from the rule. The amount is filled in and the wallet signs.
  await page.getByRole("link", { name: "Sell and cash out WIF" }).click();
  await expect(page.getByText(/Your exit rule fired: sell 50%/)).toBeVisible();
  await expect(page.getByLabel("Amount to sell, in WIF")).toHaveValue(/[1-9]/);
  await page.getByRole("button", { name: "Sell and go to step 2" }).click();
  await page
    .getByLabel("Mobile number, with country code")
    .fill("+14155550100");
  await page.getByLabel("Amount to load, in USD").fill("100");
  await page.getByRole("button", { name: "Create the payment" }).click();
  await page.getByRole("button", { name: "Pay from the demo wallet" }).click();
  await expect(
    page.getByText("On your virtual card", { exact: true }),
  ).toBeVisible();

  // Selling finishes the rule.
  await page.goto("/rules");
  await expect(page.getByText("Done. You sold")).toBeVisible();

  // The card activates.
  await page.goto("/card");
  await expect(
    page.getByText("Vibed is switching your virtual card on."),
  ).toBeVisible();
  await desk("Clock +1 minute");
  await closeDesk();
  await expect(page.getByText("Switched on")).toBeVisible();

  // A purchase arrives and prints a receipt.
  await page.getByLabel("Shop").fill("NIGHT NOODLES");
  await page.getByLabel("Amount, USD").fill("40");
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await expect(page.getByText("60.00", { exact: true })).toBeVisible();
  await page.goto("/receipts");
  const receipt = page
    .getByRole("listitem")
    .filter({ hasText: "NIGHT NOODLES" });
  const printed = await receipt.getByText(/^\+\d+\.\d\d$/).innerText();
  const spent = printed.slice(1);
  expect(Number(spent)).toBeGreaterThan(0);

  // Share it and go public.
  await receipt.getByLabel("Shared: anyone with the link can see it").click();
  const link = receipt.getByRole("link", { name: /^\/r\// });
  const path = await link.innerText();
  await page.goto("/settings");
  await page.getByRole("textbox", { name: "Handle" }).fill(handle);
  await page.getByLabel("Show my handle on the leaderboard").check();
  await page.getByRole("button", { name: "Save the profile" }).click();
  await expect(page.getByRole("link", { name: `/u/${handle}` })).toBeVisible();

  // A stranger sees the same number on the receipt, the board and the profile.
  const context = await browser.newContext();
  const stranger = await context.newPage();
  await stranger.goto(path);
  await expect(stranger.getByRole("article").getByText(printed)).toBeVisible();
  await stranger.goto("/leaderboard");
  const row = stranger.getByRole("row").filter({ hasText: `@${handle}` });
  await expect(row.getByRole("cell", { name: spent })).toBeVisible();
  await row.getByRole("link", { name: `@${handle}` }).click();
  await expect(
    stranger.getByRole("heading", { level: 1, name: `@${handle}` }),
  ).toBeVisible();
  await expect(stranger.getByText("NIGHT NOODLES")).toHaveCount(0);
  await context.close();
});
