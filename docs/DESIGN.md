# Design

## The one idea

**A receipt.** The product's proof is a shop receipt, so the whole interface borrows from one: narrow columns, a monospace face for every number, dashed rules, a torn edge, a total at the bottom. The leaderboard is a long till roll. A public receipt page is one receipt on a table.

Use `.claude/skills/frontend-design/SKILL.md` and `.claude/skills/design-taste-frontend/SKILL.md` for the craft. This file only fixes the direction.

## Fixed choices

- **Paper and ink.** A warm off-white paper and near-black ink for content. One accent, a thermal-printer red, for the single most important number on a screen. Dark mode is carbon paper: dark sheet, pale ink, same red.
- **Type.** One monospace face for numbers, tickers and totals. One plain grotesque for sentences. Load both with `next/font` so the build has no network dependency at runtime.
- **Numbers line up.** Tabular figures, right-aligned amounts, a fixed number of decimals per column.
- **Green and red candles appear only on charts.** Elsewhere a gain is a plus sign and a number.
- **Motion is a printer.** A new receipt feeds down line by line once. Nothing else animates for decoration. Respect `prefers-reduced-motion`.

## Screens

| Screen | The job it does |
|---|---|
| Landing | Show three real public receipts and the top of the leaderboard, then one button: connect wallet |
| Terminal | Find a token and trade it, with the quote and the fee stated before the signature |
| Positions | Each holding with its cost, its gain, a "cash out" button and its exit rules |
| Cash-out | Two numbered steps, sell then load, with the state of each always visible and a way to resume |
| Card | The virtual card, its balance, details on request, add to Apple Pay or Google Pay, codes, freeze |
| Receipts | The trader's receipts, each with a share switch |
| Public receipt | One receipt: amount, category, "paid by $TICKER", the gain, the date. A link to the leaderboard |
| Leaderboard | Rank by spent profit, weekly and all time |
| Profile | A trader's shared receipts and exit rule shapes, with "copy exits" |

## Words

- "Virtual card", always.
- State what happened: "Sold 30% of WIF for 240.00 USDC", "Card loaded with 200.00". Buttons say what they do: "Sell", "Load card", "Share receipt".
- Empty states tell the next step in one line.
- Errors say what failed, whether any money moved, and what to do next.

## Access

Keyboard reachable, visible focus, labels on every input, text contrast of at least 4.5 to 1, touch targets of at least 44 pixels, and an axe scan with no serious issue on every page.

## The share image

1200 by 630. One receipt on paper: the amount large, "paid by $TICKER +212%", the category, the date, the Realized mark. It carries no merchant name unless the trader turned that on, and never a card detail.
