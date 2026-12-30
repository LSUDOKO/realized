import { expect, type Page } from "@playwright/test";
import { expectAccessible, shoot, test } from "./helpers";

/** The share picture a page names, fetched the way a link preview does it. */
async function picture(page: Page, saveAs: string | null) {
  const address = await page
    .locator('meta[property="og:image"]')
    .getAttribute("content");
  expect(address).toContain(new URL(page.url()).origin);
  const answer = await page.request.get(address as string);
  expect(answer.headers()["content-type"]).toBe("image/png");
  if (saveAs && process.env.SHOTS) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync("test-results/shots", { recursive: true });
    writeFileSync(`test-results/shots/${saveAs}.png`, await answer.body());
  }
}

test.describe("sharing", () => {
  test("a week becomes a page and a picture", async ({ page }, info) => {
    await page.goto("/u/mira");
    const score = await page
      .getByRole("main")
      .getByText("This week", { exact: true })
      .locator("..")
      .innerText();
    await page.getByRole("link", { name: "This week's recap" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "@mira" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/u\/mira\/week\/\d{4}-\d\d-\d\d$/);
    // The title streams in after the content.
    await expect(page).toHaveTitle(/^@mira spent [\d.]+ USD of profit/);
    const printed = await page
      .getByText(/^\+\d+\.\d\d$/)
      .filter({ visible: true })
      .innerText();
    expect(score).toContain(printed.slice(1));

    const post = await page
      .getByRole("link", { name: "Post on X" })
      .getAttribute("href");
    expect(new URL(post as string).searchParams.get("url")).toBe(page.url());
    await expectAccessible(page);
    await shoot(page, info, "29-recap");
    await picture(page, "29-recap-image");
  });

  test("a week that is no Monday has no recap", async ({ page }) => {
    await page.goto("/u/mira/week/2026-12-22");
    await expect(
      page.getByRole("heading", { name: "There is no recap at this link." }),
    ).toBeVisible();
  });

  test("the front page has its own picture", async ({ page }) => {
    await page.goto("/");
    await picture(page, "29-home-image");
  });
});
