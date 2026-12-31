import { expect } from "@playwright/test";
import { expectAccessible, shoot, test } from "./helpers";

test("a visitor without a wallet runs the sandbox from sale to refund", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .getByRole("link", { name: "Run a real sandbox virtual card" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expectAccessible(page);
  await expect(page.getByText("This trade never happened.")).toBeVisible();
  await page.getByRole("button", { name: "Run the sample trade" }).click();
  // The keyboard follows to the next step.
  await expect(
    page.getByRole("button", { name: "Order it on the sandbox" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Order it on the sandbox" }).click();
  await page.getByRole("button", { name: "Let the sandbox pay" }).click();
  await expect(page.getByText("payment.completed")).toBeVisible();
  await expect(page.getByText("card.issued")).toBeVisible();

  // A reload picks the run up where it was.
  await page.reload();
  await page
    .getByRole("button", { name: "Buy something at SAMPLE CAFE" })
    .click();
  await expect(page.getByText("card.transaction")).toBeVisible();
  await expect(page.getByText("Signature verified")).toHaveCount(3);
  await expect(page.getByText("15.00 USD")).toBeVisible();
  await expectAccessible(page);
  await shoot(page, info, "44-try");

  await page.getByRole("button", { name: "Refund the purchase" }).click();
  await expect(page.getByText("so the credit is gone")).toBeVisible();
  await expect(page.getByText("0.00 USD", { exact: true })).toBeVisible();
  // A finished step keeps a heading that says what happened.
  for (const name of [
    "Sample trade sold",
    "Virtual card ordered",
    "80.00 USD on the virtual card",
    "30.00 USD spent",
    "Purchase refunded",
  ]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  // Filmed in one screen on a desktop.
  if (info.project.name === "desktop") {
    await page.setViewportSize({ width: 1440, height: 810 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const run = await page
      .getByRole("list")
      .first()
      .locator("..")
      .boundingBox();
    expect(run && run.y + run.height).toBeLessThanOrEqual(810);
  }
  await expectAccessible(page);
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(
    page.getByRole("button", { name: "Run the sample trade" }),
  ).toBeVisible();
  // Only the page itself: streamed HTML waits in a hidden copy for a moment.
  await expect(
    page.locator("#main").getByText(/^Completed sandbox runs so far: \d+\./),
  ).toBeVisible();
});

test("a step that fails says so, and an unknown run can start again", async ({
  page,
}) => {
  await page.route("**/api/try", (route) =>
    route.fulfill({
      status: 503,
      json: {
        error: "provider_busy",
        message: "Vibed’s sandbox is busy. Try again in a minute.",
      },
    }),
  );
  await page.goto("/try");
  await page.getByRole("button", { name: "Run the sample trade" }).click();
  await page.getByRole("button", { name: "Order it on the sandbox" }).click();
  await expect(page.getByText("Vibed’s sandbox is busy.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Order it on the sandbox" }),
  ).toBeEnabled();

  await page.goto(`/try?run=run_${"0".repeat(32)}`);
  await expect(
    page.getByText("We have no sandbox run like that."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Start again" })).toBeVisible();
});
