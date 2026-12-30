import { expect } from "@playwright/test";
import { expectAccessible, test } from "./helpers";

test("replays a mixed purchase, duplicate, refund and shared step without a wallet", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Replay a sample receipt").click();
  const credit = page.locator("main strong");
  await expect(credit).toHaveText("$15.00");
  await page.getByText("Mixed funds").click();
  await expect(credit).toHaveText("$5.00");
  await page.getByText("Next event").click();
  await expect(page).toHaveURL(/#mixed-5$/);
  await expect(credit).toHaveText("$5.00");
  await page.reload();
  await expect(credit).toHaveText("$5.00");
  await expectAccessible(page);
  await page.getByText("Next event").click();
  await expect(credit).toHaveText("$0.00");
  await page.getByText("Back", { exact: true }).click();
  await page.getByText("Losing trade").click();
  await expect(credit).toHaveText("$0.00");
  await page.getByText("Next event").click();
  await page.getByText("Next event").click();
  await page.getByText("Start over").click();
  await expect(page).toHaveURL(/#loss-1$/);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});

test("estimates mixed funding locally and unwinds the last draw first", async ({
  page,
}) => {
  await page.goto("/replay");
  const planner = page.getByRole("region", { name: "Purchase planner" });
  await expect(planner).toContainText("$5.00");
  await planner.getByLabel("Refund, USD").fill("6");
  await expect(planner).toContainText("$2.00");
  await expect(planner).toContainText("Refund removes $3.00");
  await planner.getByLabel("Purchase, USD").fill("1.");
  await expect(planner).toContainText("two decimal places");
  await planner.getByLabel("Purchase, USD").fill("101");
  await expect(planner).toContainText("exceeds");
  await expect(planner).not.toContainText("Estimated profit spent");
  await planner.getByLabel("Purchase, USD").fill("5");
  await expect(planner).toContainText("Enter a refund");
});

test("keeps fractional cents visible on narrow phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/replay");
  const planner = page.getByRole("region", { name: "Purchase planner" });
  await planner.getByLabel("Purchase, USD").fill("20.01");
  await expect(planner).toContainText("$0.005");
  await expect(planner).toContainText("$20.005");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
