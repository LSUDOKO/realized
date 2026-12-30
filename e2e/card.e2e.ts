import { expect } from "@playwright/test";
import {
  connect,
  expectAccessible,
  fund,
  loadCard,
  shoot,
  test,
} from "./helpers";

test.describe("virtual card page", () => {
  test("says how to get a card when there is none", async ({ page }) => {
    await page.goto("/card");
    await expect(
      page.getByText("Connect a wallet to see your virtual card."),
    ).toBeVisible();
    await connect(page);
    await expect(page.getByText("You have no virtual card yet.")).toBeVisible();
    await expect(
      page.getByRole("main").getByRole("link", { name: "Cash out" }),
    ).toBeVisible();
    await expectAccessible(page);
  });

  test("follows the order, then shows details, codes, freeze and purchases", async ({
    page,
  }, info) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await loadCard(page);

    // Vibed takes a moment to switch a new card on.
    await page.getByRole("link", { name: "Go to your virtual card" }).click();
    await expect(
      page.getByText("Vibed is switching your virtual card on."),
    ).toBeVisible();
    await expect(page.getByText("Virtual card issued by Vibed")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "20-card-activating");
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: "Clock +1 minute" }).click();
    await page.getByRole("button", { name: "Close demo desk" }).click();

    await expect(page.getByText("Switched on")).toBeVisible();
    await expect(page.getByText("Standard virtual card")).toBeVisible();
    await expect(page.getByText("100.00", { exact: true })).toBeVisible();
    await expect(page.getByText(/^Virtual card ending \w{4}$/)).toBeAttached();

    const plan = page.getByRole("region", { name: "Purchase planner" });
    await plan.getByLabel("Purchase, USD").fill("20");
    await expect(plan).toContainText("$80.00");
    await expect(plan).toContainText("Estimated profit spent");
    // Purchases: one approved, one declined.
    const list = page.getByRole("region", {
      name: "Virtual card transactions",
    });
    await expect(list.getByText("Nothing yet.")).toBeVisible();
    await page.getByLabel("Shop").fill("NIGHT NOODLES");
    await page.getByLabel("Amount, USD").fill("20");
    await page.getByRole("button", { name: "Buy", exact: true }).click();
    await expect(list.getByText("NIGHT NOODLES")).toBeVisible();
    await expect(list.getByText(/Profit spent: [\d.]+ USD\.$/)).toBeVisible();
    await expect(page.getByText("80.00", { exact: true })).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "20-card");

    // Frozen: the next purchase is declined and the balance stays.
    await page.getByRole("button", { name: "Freeze the virtual card" }).click();
    await expect(page.getByText("Frozen", { exact: true })).toBeVisible();
    await page.getByLabel("Shop").fill("LATE TAXI");
    await page.getByRole("button", { name: "Buy", exact: true }).click();
    await expect(
      list.getByText(/Declined.*No money left the virtual card\./),
    ).toBeVisible();
    await expect(page.getByText("80.00", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: "Unfreeze the virtual card" })
      .click();
    await expect(page.getByText("Switched on")).toBeVisible();

    // The screenshot above is taken before any detail, link or code is on screen:
    // none of them belongs in a file.
    // Details: shown on request, hidden on request.
    await expect(
      page.getByText("Virtual card number", { exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Show virtual card details" })
      .click();
    await expect(
      page.getByText("Virtual card number", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Security code (CVV)")).toBeVisible();
    await page.getByRole("button", { name: "Hide the details" }).click();
    await expect(
      page.getByText("Virtual card number", { exact: true }),
    ).toHaveCount(0);

    // Apple Pay and Google Pay: a button on a phone, a code to scan on a computer.
    await page
      .getByRole("button", { name: "Add to Apple Pay or Google Pay" })
      .click();
    if (info.project.name === "phone") {
      await expect(
        page.getByRole("link", { name: /Add to this phone.s wallet/ }),
      ).toHaveAttribute("href", /^https:\/\/vibed\.cards\//);
      await expect(
        page.getByRole("img", { name: /QR code that adds this virtual card/ }),
      ).toHaveCount(0);
    } else {
      await expect(
        page.getByRole("img", { name: /QR code that adds this virtual card/ }),
      ).toBeVisible();
    }

    // A security code arrives live.
    await expect(page.getByText("None right now.")).toBeVisible();
    await page.getByRole("button", { name: "Demo: send a code" }).click();
    await expect(
      page.getByRole("region", { name: "Security codes" }).getByText(/^\d{6}$/),
    ).toBeVisible();
  });
});
