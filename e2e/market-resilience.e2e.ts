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
  await page.getByRole("link", { name: /^WIF/ }).click();
  await expect(
    page.getByText("Top holders are temporarily unavailable."),
  ).toBeVisible();
  await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();
  await expect(page.getByText("No holders to show yet.")).toHaveCount(0);
});
