import { expect } from "@playwright/test";
import { connect, expectAccessible, fund, shoot, test } from "./helpers";

test.describe("landing page", () => {
  test("shows the rule, real shared receipts and the top of the board", async ({
    page,
  }, info) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Paper gains\s*don.t count\./,
    );
    await expect(page.getByText("Score = profit you spent")).toBeVisible();

    const receipts = page
      .getByRole("region", { name: "Latest shared receipts" })
      .getByRole("article");
    await expect(receipts).toHaveCount(3);
    await expect(receipts.first().getByText("Profit spent")).toBeVisible();

    const board = page.getByRole("region", { name: "Top of the leaderboard" });
    await expect(board.getByRole("listitem").first()).toContainText("@mira");
    // Other tests add private traders to the board, so there may be more than one.
    await expect(board.getByText("Private trader").first()).toBeVisible();

    await expectAccessible(page);
    await shoot(page, info, "17-landing");
  });

  test("connects a wallet, adds demo USDC and disconnects", async ({
    page,
  }) => {
    await page.goto("/");
    await connect(page);
    await expect(page.getByText("Connected wallet")).toBeAttached();
    // Signed in: the page no longer offers to connect.
    await expect(
      page.getByRole("button", { name: "Connect demo wallet" }),
    ).toHaveCount(0);
    await fund(page);
    await expectAccessible(page);

    await page.reload();
    await expect(
      page.getByRole("button", { name: "Disconnect" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Disconnect" }).click();
    await expect(
      page
        .getByRole("banner")
        .getByRole("button", { name: "Connect demo wallet" }),
    ).toBeVisible();
  });
});

test("every answer carries the security headers", async ({ request }) => {
  for (const path of ["/", "/trade", "/api/config", "/r/none", "/nowhere"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("a wrong link leads somewhere", async ({ page }, info) => {
  const answer = await page.goto("/no/such/page");
  expect(answer?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "There is no page here." }),
  ).toBeVisible();
  await expectAccessible(page);
  await shoot(page, info, "30-not-found");
});

test("the film plays on its own page, with captions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Watch the film" }).click();
  await expect(
    page.getByRole("heading", { name: "Realized in 93 seconds" }),
  ).toBeVisible();
  const captions = await page.locator("video track").getAttribute("src");
  expect((await page.request.get(captions as string)).status()).toBe(200);
  await expectAccessible(page);
});

test("explains the score and reverses a refund without a wallet", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Try the score calculator" }).click();
  const calculator = page.getByRole("region", { name: "How much counts?" });
  const score = calculator.locator("output");
  await expect(score).toHaveText("$15.00");
  await calculator
    .getByRole("slider", { name: "Original cost" })
    .press("ArrowRight");
  await expect(score).toHaveText("$13.50");
  await calculator.getByRole("checkbox").check();
  await expect(score).toHaveText("$0.00");
  await page.getByRole("button", { name: /Sell it/ }).click();
  await expect(page.getByText(/sale confirmed · no score yet/)).toBeVisible();
});
