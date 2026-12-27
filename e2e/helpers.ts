import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

/** No serious or critical accessibility issue on the page as it is now. */
export async function expectAccessible(page: Page): Promise<void> {
  // axe ships types for a newer Playwright. The page it gets is the same object.
  type AxePage = ConstructorParameters<typeof AxeBuilder>[0]["page"];
  const { violations } = await new AxeBuilder({
    page: page as unknown as AxePage,
  }).analyze();
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    );
  expect(serious).toEqual([]);
}

/** With SHOTS=1, saves the page for the pull request at this project's width. */
export async function shoot(
  page: Page,
  info: TestInfo,
  name: string,
): Promise<void> {
  if (process.env.SHOTS !== "1") return;
  await page.screenshot({
    path: `docs/screenshots/${name}-${info.project.name}.png`,
    fullPage: true,
  });
}

/** Signs in with a fresh demo wallet. */
export async function connect(page: Page): Promise<void> {
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Connect demo wallet" })
    .click();
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
}

/** Opens the demo desk and adds 1,000 USDC to the connected wallet. */
export async function fund(page: Page): Promise<void> {
  const open = page.getByRole("button", { name: "Open demo desk" });
  if (await open.isVisible()) await open.click();
  await page.getByRole("button", { name: "Add 1,000 USDC" }).click();
  await expect(
    page.getByText("Added 1,000.00 USDC to your demo wallet."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close demo desk" }).click();
}
