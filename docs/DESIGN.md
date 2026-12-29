# Design

## The one idea

**Profit is light until it is spent.** Everything sits in near-black space. Glass objects are lit from above by one beam: a chart, a virtual card, a receipt, in the order a profit goes through. The receipt is still the proof, so it stays the brightest sheet on every page it appears on.

This file fixes the direction. The tokens live in `src/app/globals.css`, the shared parts in `src/ui/kit.tsx`.

## Fixed choices

- **Dark only.** `void` behind everything, `panel` and `raised` for sheets, `line` for hairlines, `ink` for text and `faded` for second-rank text.
- **One hue.** `accent` for text and lines, `glow` for the filled main button, `beam` for light. One `glow` button per view.
- **Green and red mean price direction and nothing else.** Charts, 24-hour changes, buy and sell. `danger` is for errors.
- **Type.** Hanken Grotesk for words, light and large in headlines. Geist Mono for numbers, tickers and totals. Both load with `next/font`, so nothing is fetched from another site.
- **Numbers line up.** Tabular figures, right-aligned amounts, a fixed number of decimals per column.
- **A receipt keeps its shape.** A narrow slip, dotted leaders between label and amount, a torn lower edge.

## Pictures

The objects in `src/art/` were generated with Codex image generation from one shared description: dark indigo glass, bright rim, one beam from above, black background. `Art` in `src/ui/art.tsx` blends the black away, so a picture sits on any dark sheet without a box. They are decoration and hidden from screen readers. A new picture has to match that description and stay under about 50 KB as WebP.

## The live scene

`src/ui/hero-engine.ts` draws the front page scene with three.js and moves it with GSAP. The picture `stack.webp` is what shows first. It stays when WebGL is missing, when the visitor asks for reduced motion, and when the computer can't keep up. The scene draws only while it is on screen.

## Charts

`src/ui/price-chart.tsx` uses TradingView's open-source Lightweight Charts, with the credit link its licence asks for. Candles, line or area, volume, 20 and 50 bar averages, a log scale and full screen. The trader's own buys, sells and average cost are drawn on the chart, because they are what an exit is measured from.

## The film

The closing panel of the front page plays `public/film/flow.mp4` once: one gain travels from the chart to the sale, the virtual card and the receipt. It was made with Remotion from `film/index.tsx`. That folder has its own `package.json`, so the app does not depend on Remotion. To change it, run `npm install` and `npm run render` in `film/`, then save the last frame as `flow.webp`, which is the still for reduced motion.

## Motion

- Sections rise into place once as they scroll into view.
- The four-step story changes its picture with the step being read.
- Cards tilt a few degrees towards the mouse. Touch and keyboard users miss nothing.
- three.js, GSAP and the chart library load only on the pages that use them.
- `prefers-reduced-motion` turns all of it off, and every page is complete without it.

## Screens

| Screen | The job it does |
|---|---|
| Landing | Explain the one rule, show three real public receipts and the top of the leaderboard, then one button: connect wallet |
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
