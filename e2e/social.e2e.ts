import { expect } from "@playwright/test";
import { buy, connect, expectAccessible, fund, shoot, test } from "./helpers";

test.describe("leaderboard, profiles and settings", () => {
  test("ranks traders by profit spent and opens a public profile", async ({
    page,
  }, info) => {
    await page.goto("/leaderboard");
    const board = page.getByRole("table");
    await expect(
      board.getByRole("row").nth(1).getByRole("cell").first(),
    ).toHaveText("1");
    await expect(board.getByText("Private trader").first()).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "22-leaderboard");

    await page.getByRole("link", { name: "All time" }).click();
    await expect(
      page.getByText("Profit spent, all time, in USD"),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "All time" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page
      .getByRole("link", { name: "@mira" })
      .filter({ visible: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "@mira" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Shared receipts" }),
    ).toBeVisible();
    // The title streams in after the page, a moment later on a slow machine.
    await expect(page).toHaveTitle(/@mira/);
    await expectAccessible(page);
    await shoot(page, info, "22-profile");
  });

  test("says so when a handle is not public", async ({ page }) => {
    await page.goto("/u/nobody_here");
    await expect(
      page.getByRole("heading", {
        name: "There is no public trader at this address.",
      }),
    ).toBeVisible();
  });

  test("sets a handle, goes public and saves a Telegram chat", async ({
    page,
  }, info) => {
    const handle = `e2e_${info.project.name}`;
    await page.goto("/settings");
    await expect(
      page.getByText("Connect a wallet to change your settings."),
    ).toBeVisible();
    await connect(page);

    // Going public needs a handle first.
    await page.getByLabel("Show my handle on the leaderboard").check();
    await page.getByRole("button", { name: "Save the profile" }).click();
    await expect(page.getByText(/Nothing changed\./)).toBeVisible();

    await page.getByRole("textbox", { name: "Handle" }).fill(handle);
    await page.getByRole("button", { name: "Save the profile" }).click();
    await expect(
      page.getByRole("link", { name: `/u/${handle}` }),
    ).toBeVisible();

    await page.getByLabel("Telegram chat id").fill("12345678");
    await page.getByRole("button", { name: "Save and send a test" }).click();
    await expect(
      page.getByText("Saved. Demo mode sends no real message."),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Turn Telegram alerts off" }),
    ).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "22-settings");

    await page.getByRole("link", { name: `/u/${handle}` }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: `@${handle}` }),
    ).toBeVisible();
    await expect(
      page.getByText(`@${handle} has not shared a receipt yet.`),
    ).toBeVisible();
  });

  test("copies a trader's exits onto a token the visitor holds", async ({
    page,
    browser,
  }, info) => {
    const handle = `lead_${info.project.name}_${info.repeatEachIndex}`;
    await page.goto("/");
    await connect(page);
    await fund(page);
    await buy(page, "BONK", "50");
    await page.goto("/rules");
    // Far above any price the other tests reach, so it stays active.
    await page.getByLabel("Multiple, like 2 for 2x").fill("900");
    await page.getByLabel("Share to sell, in percent").fill("40");
    await page.getByRole("button", { name: "Save the rule" }).click();
    await expect(page.getByText(/^Saved: sell 40% of your BONK/)).toBeVisible();
    await page.goto("/settings");
    await page.getByRole("textbox", { name: "Handle" }).fill(handle);
    await page.getByLabel("Show my handle on the leaderboard").check();
    await page.getByRole("button", { name: "Save the profile" }).click();
    await expect(
      page.getByRole("link", { name: `/u/${handle}` }),
    ).toBeVisible();

    const context = await browser.newContext();
    const visitor = await context.newPage();
    await visitor.goto(`/u/${handle}`);
    const exits = visitor.getByRole("region", { name: "Exit rules" });
    await expect(exits.getByRole("listitem")).toHaveText([
      "BONK: sell 40% at 900x average cost",
    ]);
    await expect(
      exits.getByText("Connect a wallet to copy these exits."),
    ).toBeVisible();

    // Holding none of the token, there is nothing to copy onto.
    await connect(visitor);
    await visitor.getByRole("button", { name: "Copy these exits" }).click();
    await expect(
      visitor.getByText(
        "No rule was copied. Skipped 1 for tokens you don't hold.",
      ),
    ).toBeVisible();

    await fund(visitor);
    await buy(visitor, "BONK", "50");
    await visitor.goto(`/u/${handle}`);
    await visitor.getByRole("button", { name: "Copy these exits" }).click();
    await expect(visitor.getByText("Copied 1 rule.")).toBeVisible();
    await visitor.getByRole("link", { name: "See your rules" }).click();
    await expect(
      visitor.getByText("Sell 40% at 900x your average cost."),
    ).toBeVisible();
    await context.close();
  });
});
