/** The pages in the header, in the order a trader meets them. */
export const NAV: {
  href: string;
  label: string;
  icon: string;
  signedIn?: boolean;
}[] = [
  {
    icon: "M5 4v4m0 8v4m-2-12h4v8H3zM12 2v3m0 7v6M10 5h4v7h-4zM19 7v4m0 7v4m-2-11h4v7h-4z",
    href: "/trade",
    label: "Trade",
  },
  {
    icon: "M6 3l14 9-14 9Z",
    href: "/try",
    label: "Try it",
  },
  {
    icon: "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8Z",
    href: "/positions",
    label: "Positions",
    signedIn: true,
  },
  {
    icon: "M3 7h16l-4-4m4 4-4 4m6 6H5l4 4m-4-4 4-4",
    href: "/cash-out",
    label: "Cash out",
    signedIn: true,
  },
  {
    icon: "M2 5h20v14H2ZM2 10h20M6 15h4",
    href: "/card",
    label: "Virtual card",
    signedIn: true,
  },
  {
    icon: "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    href: "/rules",
    label: "Rules",
    signedIn: true,
  },
  {
    icon: "M5 3h14v18l-4-2-3 2-3-2-4 2ZM9 8h6m-6 5h5",
    href: "/receipts",
    label: "Receipts",
    signedIn: true,
  },
  {
    icon: "M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3q0 7 5 7m9-7h4q0 7-5 7m-4 2v6m-4 0h8",
    href: "/leaderboard",
    label: "Leaderboard",
  },
  {
    icon: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0m4 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
    href: "/settings",
    label: "Settings",
    signedIn: true,
  },
];
