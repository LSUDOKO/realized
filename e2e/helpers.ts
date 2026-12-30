import AxeBuilder from "@axe-core/playwright";
import {
  test as base,
  expect,
  type Page,
  type TestInfo,
} from "@playwright/test";

/** Fails any test whose pages break the content security policy. */
export const test = base.extend<{ policy: undefined }>({
  policy: [
    async ({ context }, use) => {
      const blocked: string[] = [];
      context.on("console", (message) => {
        if (/Content Security Policy/i.test(message.text())) {
          blocked.push(message.text());
        }
      });
      await use(undefined);
      expect(blocked).toEqual([]);
    },
    { auto: true },
  ],
});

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

/**
 * With SHOTS=1, saves the page for the pull request at this project's width.
 * A full-page picture turns Chrome's touch emulation off, so the phone test of
 * the virtual card page fails in such a run. Judge the tests without SHOTS.
 */
export async function shoot(
  page: Page,
  info: TestInfo,
  name: string,
): Promise<void> {
  if (process.env.SHOTS !== "1") return;
  // Pictures further down load on scroll, which a full-page picture never does.
  await page.evaluate(async () => {
    const pictures = [...document.images];
    for (const picture of pictures) picture.loading = "eager";
    await Promise.allSettled(pictures.map((picture) => picture.decode()));
  });
  await page.screenshot({
    path: `test-results/shots/${name}-${info.project.name}.png`,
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

/** Buys a token on its page with the connected, funded wallet. */
export async function buy(
  page: Page,
  symbol: string,
  usd: string,
): Promise<void> {
  await page.goto("/trade");
  await page.getByRole("link", { name: new RegExp(`^${symbol}`) }).click();
  await page.getByLabel("Spend, in USDC").fill(usd);
  await page.getByRole("button", { name: `Buy ${symbol}` }).click();
  await expect(
    page.getByText(new RegExp(`^Bought [\\d.,]+ ${symbol} for`)),
  ).toBeVisible();
}

/** Doubles a token's price from its page. The demo's way to make a profit. */
export async function doublePrice(page: Page): Promise<void> {
  const price = page.getByText(/^Price \$/);
  const before = await price.innerText();
  await page.getByRole("button", { name: "Double it" }).click();
  await expect(price).not.toHaveText(before);
}

/** From a connected, funded wallet: buy, double the price, sell half, load the card. */
export async function loadCard(page: Page, load = "100"): Promise<void> {
  await buy(page, "WIF", "200");
  await doublePrice(page);
  await page.goto("/cash-out");
  await page.getByRole("button", { name: "50%" }).click();
  await page.getByRole("button", { name: "Sell and go to step 2" }).click();
  await page
    .getByLabel("Mobile number, with country code")
    .fill("+14155550100");
  await page.getByLabel("Amount to load, in USD").fill(load);
  await page.getByRole("button", { name: "Create the payment" }).click();
  await page.getByRole("button", { name: "Pay from the demo wallet" }).click();
  await expect(
    page.getByText("On your virtual card", { exact: true }),
  ).toBeVisible();
}
