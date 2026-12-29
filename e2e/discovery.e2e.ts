import { expect } from "@playwright/test";
import { expectAccessible, test } from "./helpers";

test("discovers listings and stocks with the keyboard", async ({ page }) => {
  await page.route("**/api/tokens", async (route) => {
    const response = await route.fetch();
    const { tokens } = await response.json();
    tokens[0].listedAt = 100;
    tokens[1].listedAt = 200;
    tokens[1].trendingRank = null;
    tokens[2].stock = true;
    await route.fulfill({ response, json: { tokens } });
  });
  await page.goto("/trade");
  const wif = page.getByRole("link", { name: /^WIF/ });
  await expect(wif).toBeVisible();
  await expect(page.getByRole("link", { name: /^BONK/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Trending" }).press("ArrowRight");
  const panel = page.getByRole("tabpanel", { name: "New" });
  await expect(panel.getByRole("link").first()).toContainText("BONK");
  await page.getByRole("tab", { name: "New" }).press("ArrowRight");
  await expect(
    page.getByRole("tabpanel", { name: "Stocks" }).getByRole("link"),
  ).toContainText("JUP");
  await expect(wif).toHaveCount(0);
});

test("keeps watchlist mints in this browser across reloads", async ({
  page,
}) => {
  await page.goto("/trade");
  const star = page.getByRole("button", { name: "Watch WIF", exact: true });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await page.getByRole("tab", { name: "Watchlist" }).click();
  await expect(star).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("tabpanel").getByRole("link")).toHaveCount(1);
  await expectAccessible(page);
  await star.click();
  await expect(page.getByText("Your watchlist is empty.")).toBeVisible();
});
