/**
 * How numbers are written on screen. Amounts arrive from the API as strings
 * of whole units, so nothing here goes through a float. Display never rounds
 * up: a number on screen is never more than the number we hold.
 */

type Amount = string | bigint | null | undefined;

const DASH = "–";

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** A scaled integer as a decimal with `places` digits, cut, not rounded. */
function cut(value: bigint, scale: number, places: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value)
    .toString()
    .padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale).slice(0, places);
  const text =
    places > 0
      ? `${group(whole)}.${fraction.padEnd(places, "0")}`
      : group(whole);
  const zero = /^[0.,]*$/.test(text);
  return negative && !zero ? `-${text}` : text;
}

/** Micro-dollars as dollars and cents: "1,234.56". */
export function fmtUsd(
  micro: Amount,
  options: { sign?: boolean } = {},
): string {
  if (micro === null || micro === undefined) return DASH;
  const value = BigInt(micro);
  const text = cut(value, 6, 2);
  return options.sign && value > 0n && text !== "0.00" ? `+${text}` : text;
}

/** Significant digits kept after the leading zeros of a small number. */
function significant(value: bigint, scale: number, keep: number): string {
  const digits = value.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  let fraction = digits.slice(digits.length - scale);
  const firstDigit = fraction.search(/[1-9]/);
  if (firstDigit < 0) return group(whole);
  fraction = fraction.slice(0, firstDigit + keep).replace(/0+$/, "");
  return fraction ? `${group(whole)}.${fraction}` : group(whole);
}

/** Token base units as a decimal: four places, or four digits if it is tiny. */
export function fmtTokens(base: Amount, decimals: number): string {
  if (base === null || base === undefined) return DASH;
  const value = BigInt(base);
  if (decimals === 0) return group(value.toString());
  const unit = 10n ** BigInt(decimals);
  if (value >= unit) {
    const text = cut(value, decimals, Math.min(4, decimals));
    return text.replace(/0+$/, "").replace(/\.$/, "");
  }
  return significant(value, decimals, 4);
}

/** Pico-dollars per token: two places above a dollar, four digits below. */
export function fmtPrice(pico: Amount): string {
  if (pico === null || pico === undefined) return DASH;
  const value = BigInt(pico);
  if (value === 0n) return "0";
  return value >= 10n ** 12n ? cut(value, 12, 2) : significant(value, 12, 4);
}

/** A gain over its cost as a signed whole percent: "+195%". */
export function fmtGain(gain: Amount, cost: Amount): string {
  if (
    gain === null ||
    gain === undefined ||
    cost === null ||
    cost === undefined
  )
    return DASH;
  const base = BigInt(cost);
  if (base <= 0n) return DASH;
  const percent = (BigInt(gain) * 100n) / base;
  return `${percent > 0n ? "+" : ""}${percent}%`;
}

export function fmtMultiple(multiple: number | null | undefined): string {
  return typeof multiple === "number" ? `${multiple.toFixed(2)}x` : DASH;
}

/** Basis points as a percent ("50%") or as a multiple ("2x"). */
export function fmtShare(
  bps: number | string | bigint,
  unit: "%" | "x" = "%",
): string {
  const value = BigInt(bps);
  const scale = unit === "%" ? 2 : 4;
  const text = cut(value, scale, scale).replace(/0+$/, "").replace(/\.$/, "");
  return `${text}${unit}`;
}

export function shortWallet(wallet: string): string {
  return wallet.length > 12
    ? `${wallet.slice(0, 4)}…${wallet.slice(-4)}`
    : wallet;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Always UTC, so the server's HTML and the browser's agree. */
export function fmtDate(
  ms: number,
  detail: "date" | "time" | "clock" = "date",
): string {
  const at = new Date(ms);
  const day = `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
  if (detail === "date") return day;
  const two = (n: number) => String(n).padStart(2, "0");
  const clock = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())} UTC`;
  return detail === "clock" ? clock : `${day}, ${clock}`;
}
