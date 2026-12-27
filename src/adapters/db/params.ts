/** Drivers disagree on how to send a bigint, so it always travels as text. */
export function toParams(params: readonly unknown[] = []): unknown[] {
  return params.map((value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}
