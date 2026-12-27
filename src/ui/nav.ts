/** The pages in the header, in the order a trader meets them. */
export const NAV: { href: string; label: string; signedIn?: boolean }[] = [
  { href: "/trade", label: "Trade" },
  { href: "/positions", label: "Positions", signedIn: true },
  { href: "/cash-out", label: "Cash out", signedIn: true },
  { href: "/card", label: "Virtual card", signedIn: true },
  { href: "/rules", label: "Rules", signedIn: true },
  { href: "/receipts", label: "Receipts", signedIn: true },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/settings", label: "Settings", signedIn: true },
];
