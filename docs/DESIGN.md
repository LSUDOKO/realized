# Design

## Visual language

Outfit sets the interface. GFS Didot gives the headlines contrast, while JetBrains Mono aligns prices and totals. All three fonts ship with their licenses in `public/fonts`. The brand mark in `src/app/icon.svg` is an R with a rising stroke. Use the same silhouette on the favicon and share images.

Dark emerald surfaces use mint for actions and champagne for highlights. Keep positive and negative changes signed so price direction is clear without color. Use the tokens in `src/app/globals.css` and controls in `src/ui/kit.tsx`.

## Art direction

- **Hero.** A landscape virtual card in thick emerald glass with fine gold guilloche waves, a small chip and three orbiting Solana coins. Use a three-quarter view, mint caustics and a black studio background. Keep the silhouette clear at phone size. No account details or text.
- **Objects.** Nine isolated sculptures in a three by three grid. Ascending candles, chip, coins, wallet, podium, receipt, shield, virtual card and target. Use consistent isometric projection, green glass and polished gold edges. Leave a black gutter around each object.
- **Packaging.** Each object ships as a separate WebP under 50 KB. The larger 4:3 hero is eager. Screen blending drops the black background. Decorative images have empty alt text. Token badges use local icons from Dexscreener matched by full Solana mint address. Unknown tokens fall back to letters.

## Interaction

The hero tilts toward the pointer over moving SVG curves. The four-step guide changes pictures when the visitor selects a step. The calculator uses the cost basis and attribution modules without persisting anything. Receipts appear as glass panels. Reduced motion disables decorative movement. Keep touch and keyboard paths independent of hover.

## Charts

`src/ui/price-chart.tsx` uses TradingView's open-source Lightweight Charts, with the credit link its licence asks for. Candles, line or area, volume, 20 and 50 bar averages, a log scale and full screen. The trader's own buys, sells and average cost are drawn on the chart, because they are what an exit is measured from.

The candle slider exposes time, prices and volume to keyboard users. Token search supports sorting by change or volume. A failed request offers a retry and a link back to the calculator.

## Screens

| Screen | The job it does |
|---|---|
| Landing | Explain the rule, try the calculator, browse shared receipts and see the leaderboard |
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
- State what happened: "Sold 30% of WIF for 240.00 USDC", "Virtual card loaded with 200.00". Buttons say what they do: "Sell", "Load more", "Share receipt".
- Empty states tell the next step in one line.
- Errors say what failed, whether any money moved, and what to do next.

## Access

Keyboard reachable, visible focus, labels on every input, text contrast of at least 4.5 to 1, touch targets of at least 44 pixels, and an axe scan with no serious issue on every page.

## The share image

1200 by 630. One lit receipt on the dark ground: the amount large, "paid by $TICKER +212%", the category, the date, the Realized mark. It carries no merchant name unless the trader turned that on, and never a card detail.
