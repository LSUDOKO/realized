import { expect } from "@playwright/test";
import {
  connect,
  expectAccessible,
  fund,
  loadCard,
  shoot,
  test,
} from "./helpers";

test.describe("receipts", () => {
  test("lists a purchase, shares it, and takes it back", async ({
    page,
    browser,
  }, info) => {
    await page.goto("/receipts");
    await expect(
      page.getByText("Connect a wallet to see your receipts."),
    ).toBeVisible();
    await connect(page);
    await expect(page.getByText("No receipts yet.")).toBeVisible();

    await fund(page);
    await loadCard(page);
    await page.goto("/card");
    await page.getByRole("button", { name: "Open demo desk" }).click();
    await page.getByRole("button", { name: "Clock +1 minute" }).click();
    await page.getByRole("button", { name: "Close demo desk" }).click();
    await page.getByLabel("Shop").fill("UBER TRIP");
    await page.getByLabel("Amount, USD").fill("30");
    await page.getByRole("button", { name: "Buy", exact: true }).click();
    await expect(page.getByText("70.00", { exact: true })).toBeVisible();

    await page.getByRole("link", { name: "See your receipts" }).click();
    const receipt = page.getByRole("listitem").filter({ hasText: "UBER TRIP" });
    await expect(receipt.getByText("Profit spent")).toBeVisible();
    await expect(page.getByText("Profit spent this week, USD")).toBeVisible();
    await expect(receipt.getByText("Private.")).toBeVisible();
    await expectAccessible(page);

    // Share it. The shop's name stays off the shared copy until asked for.
    await receipt.getByLabel("Shared: anyone with the link can see it").click();
    const link = receipt.getByRole("link", { name: /^\/r\// });
    await expect(link).toBeVisible();
    await shoot(page, info, "21-receipts");
    const path = await link.innerText();

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(path);
    await expect(
      visitor.getByRole("heading", { level: 1, name: "Transport" }),
    ).toBeVisible();
    await expect(
      visitor.getByRole("article").getByText("Profit spent", { exact: true }),
    ).toBeVisible();
    await expect(visitor.getByText("UBER TRIP")).toHaveCount(0);
    await expect(visitor).toHaveTitle(/USD of profit, spent on transport/);
    const image = await visitor
      .locator('meta[property="og:image"]')
      .getAttribute("content");
    expect(image).toContain(
      `${new URL(page.url()).origin}${path}/opengraph-image`,
    );
    await expectAccessible(visitor);
    await shoot(visitor, info, "21-public-receipt");

    // The share image is a real 1200 by 630 PNG.
    const picture = await visitor.request.get(
      new URL(image as string).pathname + new URL(image as string).search,
    );
    expect(picture.status()).toBe(200);
    expect(picture.headers()["content-type"]).toBe("image/png");
    const bytes = await picture.body();
    expect(bytes.readUInt32BE(16)).toBe(1200);
    expect(bytes.readUInt32BE(20)).toBe(630);
    if (process.env.SHOTS === "1" && info.project.name === "desktop") {
      const { mkdirSync, writeFileSync } = await import("node:fs");
      mkdirSync("test-results/shots", { recursive: true });
      writeFileSync("test-results/shots/21-share-image.png", bytes);
    }

    await receipt
      .getByLabel("Show the shop's name on the shared receipt")
      .click();
    await expect(
      receipt.getByLabel("Show the shop's name on the shared receipt"),
    ).toBeChecked();
    await visitor.reload();
    await expect(
      visitor.getByRole("article").getByText("UBER TRIP"),
    ).toBeVisible();

    // Private again: the link stops working.
    await receipt.getByLabel("Shared: anyone with the link can see it").click();
    await expect(receipt.getByText("Private.")).toBeVisible();
    await visitor.reload();
    await expect(
      visitor.getByRole("heading", {
        name: "There is no shared receipt at this link.",
      }),
    ).toBeVisible();
    await visitor.context().close();
  });

  test("shows a seeded shared receipt to anyone", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("region", { name: "Latest shared receipts" })
      .getByRole("listitem")
      // Other tests share receipts too, some from private traders.
      .filter({ hasText: "Spent by @" })
      .getByRole("link")
      .first()
      .click();
    await expect(
      page.getByRole("heading", { name: "What this receipt says" }),
    ).toBeVisible();
    // The landing page stays mounted but hidden, so count only what shows.
    await expect(
      page.getByText(/^Spent by @/).filter({ visible: true }),
    ).toHaveCount(1);
    // The picture has one more line when the trader is named.
    const picture = await page.request.get(`${page.url()}/opengraph-image`);
    expect(picture.status()).toBe(200);
    expect(picture.headers()["content-type"]).toBe("image/png");
  });
});
