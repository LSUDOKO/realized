/**
 * A broad category for a receipt, guessed from the merchant text. A shared
 * receipt shows the category, never the merchant, unless the owner opts in.
 */

const KEYWORDS: [string, RegExp][] = [
  ["Coffee", /coffee|cafe|café|espresso|starbucks|roast/i],
  [
    "Groceries",
    /grocer|market|supermarket|whole foods|trader joe|aldi|lidl|tesco|kroger/i,
  ],
  [
    "Food",
    /restaurant|pizza|burger|sushi|taco|kitchen|diner|grill|bakery|deli|doordash|uber eats|deliveroo/i,
  ],
  [
    "Travel",
    /airline|airways|flight|hotel|airbnb|booking|expedia|hostel|rail|train/i,
  ],
  [
    "Transport",
    /uber|lyft|taxi|metro|transit|parking|fuel|gas station|shell|chevron/i,
  ],
  [
    "Subscriptions",
    /netflix|spotify|youtube|apple\.com|icloud|disney|hbo|prime video|patreon|subscription/i,
  ],
  [
    "Software",
    /github|openai|anthropic|vercel|cloudflare|aws|google cloud|notion|figma|domain|hosting/i,
  ],
  ["Games", /steam|playstation|xbox|nintendo|epic games|riot/i],
  [
    "Shopping",
    /amazon|ebay|etsy|shop|store|mall|nike|adidas|zara|ikea|apple store/i,
  ],
  ["Health", /pharmacy|clinic|dental|doctor|gym|fitness/i],
  ["Bills", /electric|water|utility|internet|mobile|telecom|insurance|rent/i],
];

export const DEFAULT_CATEGORY = "Purchase";

export function categoryFor(merchant: string | null | undefined): string {
  if (!merchant) return DEFAULT_CATEGORY;
  for (const [category, pattern] of KEYWORDS) {
    if (pattern.test(merchant)) return category;
  }
  return DEFAULT_CATEGORY;
}
