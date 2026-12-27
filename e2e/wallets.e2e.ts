import { expect, type Page } from "@playwright/test";
import { expectAccessible, shoot, test } from "./helpers";

/** The page as a visitor to the real app gets it: no demo wallet. */
async function realMode(page: Page) {
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), fakes: false },
    });
  });
}

/** Puts Wallet Standard wallets in the browser. They sign with a real key. */
async function install(page: Page, names: string[]) {
  await page.addInitScript((wallets) => {
    const alphabet =
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const base58 = (bytes: Uint8Array) => {
      let n = bytes.reduce((sum, byte) => sum * 256n + BigInt(byte), 0n);
      let text = "";
      for (; n > 0n; n /= 58n) text = alphabet[Number(n % 58n)] + text;
      for (const byte of bytes) {
        if (byte !== 0) break;
        text = `1${text}`;
      }
      return text;
    };
    for (const name of wallets) {
      let key: CryptoKey;
      const wallet = {
        name,
        accounts: [],
        features: {
          "standard:connect": {
            connect: async () => {
              const pair = (await crypto.subtle.generateKey("Ed25519", true, [
                "sign",
                "verify",
              ])) as CryptoKeyPair;
              key = pair.privateKey;
              const publicKey = new Uint8Array(
                await crypto.subtle.exportKey("raw", pair.publicKey),
              );
              return { accounts: [{ address: base58(publicKey), publicKey }] };
            },
          },
          "solana:signMessage": {
            signMessage: async ({ message }: { message: BufferSource }) => [
              {
                signature: new Uint8Array(
                  await crypto.subtle.sign("Ed25519", key, message),
                ),
              },
            ],
          },
          "solana:signTransaction": { signTransaction: async () => [] },
        },
      };
      window.addEventListener("wallet-standard:app-ready", (event) =>
        (
          event as CustomEvent<{ register: (w: unknown) => void }>
        ).detail.register(wallet),
      );
    }
  }, names);
}

const connect = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("button", { name: "Connect wallet" })
    .click();

test.describe("real wallets", () => {
  test("the only wallet signs in without a question", async ({ page }) => {
    await realMode(page);
    await install(page, ["Phantom"]);
    await page.goto("/");
    await connect(page);
    await expect(
      page.getByRole("button", { name: "Disconnect" }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("two wallets: the trader picks one", async ({ page }, info) => {
    await realMode(page);
    await install(page, ["Phantom", "Solflare"]);
    await page.goto("/");
    await connect(page);
    const dialog = page.getByRole("dialog", { name: "Which wallet?" });
    await expect(dialog.getByRole("button", { name: "Phantom" })).toBeVisible();
    await expectAccessible(page);
    await shoot(page, info, "27-which-wallet");
    await dialog.getByRole("button", { name: "Solflare" }).click();
    await expect(
      page.getByRole("button", { name: "Disconnect" }),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test("no wallet: the page says how to go on", async ({ browser }, info) => {
    const phone = info.project.name === "phone";
    const context = await browser.newContext({
      ...info.project.use,
      userAgent: phone
        ? "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148 Safari/604.1"
        : undefined,
    });
    const page = await context.newPage();
    await realMode(page);
    await page.goto("/leaderboard");
    await connect(page);
    if (phone) {
      const here = encodeURIComponent(page.url());
      await expect(
        page.getByRole("link", { name: "Open in Phantom" }),
      ).toHaveAttribute(
        "href",
        `https://phantom.com/ul/browse/${here}?ref=${encodeURIComponent(new URL(page.url()).origin)}`,
      );
      await expect(
        page.getByRole("link", { name: "Open in Solflare" }),
      ).toHaveAttribute("href", /^https:\/\/solflare\.com\/ul\/v1\/browse\//);
    } else {
      await expect(
        page.getByRole("link", { name: "Get Phantom" }),
      ).toBeVisible();
    }
    await expectAccessible(page);
    await shoot(page, info, "27-no-wallet");
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await context.close();
  });
});
