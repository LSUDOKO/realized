/**
 * Links that open a page inside a wallet's own browser. A phone browser has no
 * wallet extensions, so this is the way in for anyone who taps a shared receipt.
 * The formats are documented by each wallet:
 * https://docs.phantom.com/phantom-deeplinks/other-methods/browse
 * https://docs.solflare.com/solflare/technical/deeplinks/other-methods/browse
 */
export function walletApps(page: string): { name: string; href: string }[] {
  const url = encodeURIComponent(page);
  const ref = encodeURIComponent(new URL(page).origin);
  return [
    {
      name: "Phantom",
      href: `https://phantom.com/ul/browse/${url}?ref=${ref}`,
    },
    {
      name: "Solflare",
      href: `https://solflare.com/ul/v1/browse/${url}?ref=${ref}`,
    },
  ];
}
