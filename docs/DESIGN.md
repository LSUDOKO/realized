# Design

## Visual language

One idea carries the brand: a paper gain is thrown away and a spent one leaves a receipt. The app is black and white with one blue light. Colour is kept for the light, the action to take and the number that counts.

| Token | On black | In a white section (`.day`) | Use |
|---|---|---|---|
| `--void` | `#050609` | `#ffffff` | The page, and text on the main button |
| `--panel`, `--raised` | `#0e1016`, `#1c1f29` | `#ffffff`, `#e4e8f2` | Solid fills, menus and tracks |
| `--ink`, `--faded` | `#ffffff`, `#a9afbf` | `#07090f`, `#4c5365` | Text |
| `--accent`, `--up` | `#86bbff`, `#74b4ff` | `#1d46ff` | Links, the score, a rising price |
| `--glow` | `#2a5cff` | `#2a5cff` | Filled surfaces under white text |
| `--down`, `--danger` | `#ff8b98`, `#ff9aa6` | `#c4242f` | A falling price, a loss, an error |
| `--beam` | `#ffbd7a` | `#a8420c` | Demo and sandbox notices |

**The light.** `src/ui/ribbon.ts` is one fragment shader that folds sheets of blue silk: navy, cobalt, azure, ice, and a little violet at the far end. It moves behind the hero and the last section of the home page, lies still in the title of each page (`public/ribbon.webp`, drawn by the same code), and runs through the black virtual card. Words never sit on its bright part: a mask keeps black under them.

**Black and white in turn.** The home page alternates. A section with the class `day` is white, and every part placed in it follows, because parts use tokens and never a fixed colour.

Panels (`.sheet`) are neutral smoked glass with a hairline border. Only the floating header blurs what passes under it, because a blur on every panel is slow on a phone. A receipt (`.slip`) stays white everywhere and sets its own tokens.

There is no green. Rising is blue and falling is rose, which also holds for most colour-blind readers, and every change carries its sign.

Outfit sets the interface and the headlines. Large headlines fade a little towards their foot (`.metal`, `.display`), and keep their plain colour where the fill is not supported or the visitor forces colours. JetBrains Mono sets prices and totals, so digits line up. Both ship with their licences in `public/fonts`.

The mark in `src/app/icon.svg` is an R whose stem is torn off like a till receipt. The favicon, the 3D coins, the virtual card and the share images use the same outline.

## Art direction

- **Live scene.** `src/ui/scene.ts` draws two acts with three.js. In the hero a printed chart that says "Unrealized gain" crumples into a ball and a virtual card takes its place. In the four steps, coins, candles, the card and a receipt stand on a ring that turns as the page scrolls. Every frame depends only on time, scroll and pointer, so a film can step through the same code.
- **When it runs.** The library loads after the page. A scene draws only while it is on screen and stops with it. Without WebGL, or when the visitor asks for less motion, a still render takes its place.
- **Renders.** Ten objects in liquid chrome and cobalt glass, made with an image model, cut out to real transparency and kept under 80 KB each. They sit on any colour. They are decoration, so their alternative text is empty.
- **Receipts.** White paper with a torn lower edge, cut with a CSS mask.
- **Token badges** use local icons matched by full Solana mint address. Unknown tokens fall back to letters.

## Interaction

On a wide screen the four steps are a tall section: scrolling moves from step to step, and choosing a step scrolls to it. On a phone, or with reduced motion, the same list works as a plain accordion. The calculator uses the cost basis and attribution modules and stores nothing. Keyboard and touch never depend on hover.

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

1200 by 630. A white receipt on black that turns blue: the amount large, "paid by $TICKER +212%", the category, the date and the Realized mark. It carries no merchant name unless the trader turned that on, and never a card detail.
