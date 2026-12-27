/** Base units as a plain decimal a person can edit: 1500000 at 6 → "1.5". */
export function unitsToText(units: bigint, decimals: number): string {
  const unit = 10n ** BigInt(decimals);
  const fraction = (units % unit)
    .toString()
    .padStart(decimals, "0")
    .replace(/0+$/, "");
  return fraction ? `${units / unit}.${fraction}` : `${units / unit}`;
}
