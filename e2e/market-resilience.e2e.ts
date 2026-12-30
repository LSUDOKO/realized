import { expect } from "@playwright/test";
import { test } from "./helpers";

test("shows trades when holders are unavailable and labels the outage", async ({
  page,
}) => {
  await page.route("**/api/tokens/*/market", async (route) => {
    const response = await route.fetch();
    const { trades } = await response.json();
    await route.fulfill({
      response,
      json: { trades, holders: [], unavailable: ["holders"] },
    });
  });
  await page.goto("/trade");
  const market = page.waitForResponse("**/api/tokens/*/market");
  await page.getByRole("link", { name: /^WIF/ }).click();
  expect((await market).status()).toBe(200);
  await expect(
    page.getByText("Top holders are temporarily unavailable."),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: /^(Buy|Sell)$/ }).first(),
  ).toBeVisible();
  await expect(page.getByText("No holders to show yet.")).toHaveCount(0);
});
