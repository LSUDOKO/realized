declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Micro-dollars (6 decimals). Equal to USDC base units. */
export type Usd = Brand<bigint, "Usd">;
/** Token base units. Carry the mint and its decimals alongside. */
export type TokenAmount = Brand<bigint, "TokenAmount">;

export type Token = {
  readonly mint: string;
  readonly symbol: string;
  readonly decimals: number;
};

/** Pico-dollars (12 decimals) per whole token. A rate, not an amount of money. */
export type Price = Brand<bigint, "Price">;

export const USD_DECIMALS = 6;
export const PRICE_DECIMALS = 12;
export const ZERO_USD = 0n as Usd;
export const ZERO_TOKENS = 0n as TokenAmount;

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/;
const UNITS = /^-?\d+$/;

/**
 * Parses a decimal number into an integer scaled by 10^scale.
 * Digits past the scale round half away from zero.
 * A JS number is read through its shortest decimal form, so 20.1 is exactly 20.1.
 */
export function parseDecimal(value: number | string, scale: number): bigint {
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new RangeError(`Not a finite number: ${value}`);
  }
  const text = String(value);
  const match = DECIMAL.exec(text);
  if (!match) {
    throw new SyntaxError(`Not a decimal number: "${text}"`);
  }
  const [, sign, whole, fraction = "", exponent = "0"] = match;
  const shift = scale + Number(exponent) - fraction.length;
  const digits = BigInt(whole + fraction);
  let scaled: bigint;
  if (shift >= 0) {
    scaled = digits * 10n ** BigInt(shift);
  } else {
    const divisor = 10n ** BigInt(-shift);
    scaled = (digits + divisor / 2n) / divisor;
  }
  return sign ? -scaled : scaled;
}

/** Prints an integer scaled by 10^scale as a decimal with no trailing zeros. */
export function formatDecimal(scaled: bigint, scale: number): string {
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled)
    .toString()
    .padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function parseUnits(units: string): bigint {
  if (!UNITS.test(units)) {
    throw new SyntaxError(`Not a base-unit string: "${units}"`);
  }
  return BigInt(units);
}

/** Parses a Vibed decimal such as 20.1 or "105.72" into micro-dollars. */
export function parseUsd(value: number | string): Usd {
  return parseDecimal(value, USD_DECIMALS) as Usd;
}

export function parseUsdUnits(units: string): Usd {
  return parseUnits(units) as Usd;
}

export function usdToUnits(amount: Usd): string {
  return amount.toString();
}

export function usdToDecimal(amount: Usd): string {
  return formatDecimal(amount, USD_DECIMALS);
}

/** For Vibed request bodies, which take JSON numbers. Never use it for arithmetic. */
export function usdToNumber(amount: Usd): number {
  return Number(usdToDecimal(amount));
}

export function addUsd(a: Usd, b: Usd): Usd {
  return (a + b) as Usd;
}

export function subUsd(a: Usd, b: Usd): Usd {
  return (a - b) as Usd;
}

export function minUsd(a: Usd, b: Usd): Usd {
  return a < b ? a : b;
}

export function maxUsd(a: Usd, b: Usd): Usd {
  return a > b ? a : b;
}

export function parseTokenUnits(units: string): TokenAmount {
  const amount = parseUnits(units);
  if (amount < 0n) {
    throw new RangeError(`A token amount can't be negative: ${units}`);
  }
  return amount as TokenAmount;
}

export function tokenUnitsToString(amount: TokenAmount): string {
  return amount.toString();
}

export function parseTokenDecimal(
  value: number | string,
  decimals: number,
): TokenAmount {
  return parseTokenUnits(parseDecimal(value, decimals).toString());
}

export function formatTokenDecimal(
  amount: TokenAmount,
  decimals: number,
): string {
  return formatDecimal(amount, decimals);
}

export function addTokens(a: TokenAmount, b: TokenAmount): TokenAmount {
  return (a + b) as TokenAmount;
}

export function subTokens(a: TokenAmount, b: TokenAmount): TokenAmount {
  if (b > a) {
    throw new RangeError(`Can't take ${b} tokens from ${a}`);
  }
  return (a - b) as TokenAmount;
}

export function minTokens(a: TokenAmount, b: TokenAmount): TokenAmount {
  return a < b ? a : b;
}

/**
 * amount × numerator / denominator in whole units.
 * "down" rounds toward zero, so parts of a whole never add up to more than it.
 * "up" rounds away from zero. Every caller that splits money uses "down".
 */
export function mulDiv<T extends bigint>(
  amount: T,
  numerator: bigint,
  denominator: bigint,
  rounding: "down" | "up" = "down",
): T {
  if (denominator <= 0n) {
    throw new RangeError("The denominator must be positive");
  }
  if (numerator < 0n) {
    throw new RangeError("The numerator can't be negative");
  }
  const product = amount * numerator;
  const quotient = product / denominator;
  if (rounding === "down" || product % denominator === 0n) {
    return quotient as T;
  }
  return (product < 0n ? quotient - 1n : quotient + 1n) as T;
}

/** Parses a terminal price such as 0.000021 or 1.92. */
export function parsePrice(value: number | string): Price {
  const price = parseDecimal(value, PRICE_DECIMALS);
  if (price < 0n) throw new RangeError(`A price can't be negative: ${value}`);
  return price as Price;
}

export function priceToDecimal(price: Price): string {
  return formatDecimal(price, PRICE_DECIMALS);
}

const PICO_PER_MICRO = 10n ** BigInt(PRICE_DECIMALS - USD_DECIMALS);

/** What an amount of a token is worth at a price, rounded toward zero. */
export function valueAt(
  amount: TokenAmount,
  decimals: number,
  price: Price,
): Usd {
  return ((amount * price) / (10n ** BigInt(decimals) * PICO_PER_MICRO)) as Usd;
}

/** How many tokens a dollar amount buys at a price, rounded toward zero. */
export function tokensFor(
  amount: Usd,
  decimals: number,
  price: Price,
): TokenAmount {
  if (price <= 0n) throw new RangeError("The price must be positive");
  return ((amount * 10n ** BigInt(decimals) * PICO_PER_MICRO) /
    price) as TokenAmount;
}
