import { expect } from "@playwright/test";
import {
  buy,
  connect,
  doublePrice,
  expectAccessible,
  fund,
  test,
} from "./helpers";

test("on a test Cards key, pages say so and a cash-out can only keep the USDC", async ({
  page,
}) => {
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), sandbox: true },
    });
  });
  await page.goto("/card");
  await expect(
    page.getByText("Virtual cards here are for testing."),
  ).toBeVisible();
  await connect(page);
  await fund(page);
  await buy(page, "WIF", "200");
  await doublePrice(page);
  await page.goto("/cash-out");
  await expect(
    page.getByText("Virtual cards here are for testing."),
  ).toBeVisible();
  await page.getByRole("button", { name: "50%" }).click();
  await page.getByRole("button", { name: "Sell and go to step 2" }).click();
  await expect(
    page.getByText("Payments are off on this test site."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create the payment" }),
  ).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Keep the USDC" }).click();
  await expect(
    page.getByText("You kept the USDC from this sale."),
  ).toBeVisible();
});

test("the trade page says when its prices are from, and when they are old", async ({
  page,
}) => {
  await page.goto("/trade");
  await expect(page.getByText(/^Prices as of \d\d:\d\d UTC$/)).toBeVisible();
  await page.route("**/api/tokens", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        asOf: Date.UTC(2026, 11, 21, 9, 5),
        stale: true,
      },
    });
  });
  await page.reload();
  await expect(
    page.getByText(/^Prices as of 09:05 UTC\. The live feed is not answering/),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^WIF/ })).toBeVisible();
});
