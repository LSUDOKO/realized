import { expect } from "@playwright/test";
import {
  buy,
  connect,
  doublePrice,
  expectAccessible,
  fund,
  shoot,
  test,
} from "./helpers";

test.describe("exit rules", () => {
  test("saves a rule, fires it when the price gets there, and cancels it", async ({
    page,
  }, info) => {
    await page.goto("/rules");
    await expect(
      page.getByText("Connect a wallet to set exit rules."),
    ).toBeVisible();
    await connect(page);
    await expect(
      page.getByText("An exit rule belongs to a token you hold."),
    ).toBeVisible();

    await fund(page);
    await buy(page, "JUP", "100");
    await page.goto("/positions");
    await page.getByRole("link", { name: "Set an exit rule for JUP" }).click();
    await expect(page.getByLabel("Token")).toHaveValue(/.+/);

    // A multiple at or below 1x is refused before anything is sent.
    await page.getByLabel("Multiple, like 2 for 2x").fill("1");
    await expect(page.getByText("The multiple must be above 1x")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save the rule" }),
    ).toBeDisabled();

    await page.getByLabel("Multiple, like 2 for 2x").fill("1.5");
    await page.getByLabel("Share to sell, in percent").fill("25");
    await page.getByRole("button", { name: "Save the rule" }).click();
    await expect(page.getByText(/^Saved: sell 25% of your JUP/)).toBeVisible();
    const rule = page.getByRole("listitem").filter({ hasText: "Sell 25%" });
    await expect(rule.getByText("Watching the price")).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "22-rules");

    // Double the price and let the tick look at it.
    await page.goto("/trade");
    await page.getByRole("link", { name: /^JUP/ }).click();
    await doublePrice(page);
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: "Run the tick" }).click();
    await expect(page.getByText("The tick ran")).toBeVisible();
    await page.getByRole("button", { name: "Close demo desk" }).click();

    await page.goto("/rules");
    await expect(
      rule.getByText("Fired. Waiting for you to sell"),
    ).toBeVisible();
    await expect(
      rule.getByRole("link", { name: "Sell and cash out JUP" }),
    ).toHaveAttribute("href", /^\/cash-out\?rule=/);

    await rule
      .getByRole("button", { name: "Cancel this rule for JUP" })
      .click();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Sell 25%" })
        .getByText("Cancelled"),
    ).toBeVisible();
  });

  test("goes from a buy to a template, and can keep watching after it fires", async ({
    page,
  }) => {
    const tick = async () => {
      await page.getByRole("button", { name: "Open demo desk" }).click();
      await page.getByRole("button", { name: "Run the tick" }).click();
      await expect(page.getByText("The tick ran")).toBeVisible();
      await page.getByRole("button", { name: "Close demo desk" }).click();
    };
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "JUP", "100");

    await page.getByRole("link", { name: "Decide your exit now" }).click();
    const template = page.getByRole("button", { name: /^A quarter early/ });
    await template.click();
    await expect(template).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Multiple, like 2 for 2x")).toHaveValue("1.5");
    await page.getByRole("button", { name: "Save the rule" }).click();
    await expect(page.getByText(/^Saved: sell 25% of your JUP/)).toBeVisible();

    await page.goto("/trade");
    await page.getByRole("link", { name: /^JUP/ }).click();
    await doublePrice(page);
    await tick();
    await page.goto("/rules");
    const rule = page.getByRole("listitem").filter({ hasText: "Sell 25%" });
    await rule.getByRole("button", { name: "Not now, keep watching" }).click();
    await expect(rule.getByText("Watching the price")).toBeVisible();
  });

  test("a rule on a set price fires at that price", async ({ page }) => {
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "JUP", "100");
    await page.getByRole("link", { name: "Decide your exit now" }).click();
    await page.getByLabel("The price reaches a set price").check();
    // Far below today's price, so the next look at it is enough.
    await page.getByLabel("Price, in USD").fill("0.000001");
    await page.getByLabel("Share to sell, in percent").fill("10");
    await page.getByRole("button", { name: "Save the rule" }).click();
    await expect(page.getByText(/^Saved: sell 10% of your JUP/)).toBeVisible();
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: "Run the tick" }).click();
    await expect(page.getByText("The tick ran")).toBeVisible();
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Sell 10%" })
        .getByText("Fired. Waiting for you to sell"),
    ).toBeVisible();
  });
});
