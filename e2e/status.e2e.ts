import { expect } from "@playwright/test";
import { expectAccessible, test } from "./helpers";

test("service checks label the demo and do not require signing in", async ({
  page,
}) => {
  await page.goto("/trade");
  await page.getByRole("link", { name: "Service status" }).click();
  await expect(page.getByText("Simulated services")).toBeVisible();
  await expect(page.getByText("✓ Passed")).toHaveCount(4);
  await expectAccessible(page);
  await page.route("**/api/status", (route) =>
    route.fulfill({ status: 503, json: { message: "Checks unavailable" } }),
  );
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("Checks unavailable")).toBeVisible();
  await expect(page.getByText("✓ Passed")).toHaveCount(0);
  await page.getByRole("link", { name: "Replay a sample receipt" }).click();
  await expect(page.locator("main strong")).toHaveText("$15.00");
});
