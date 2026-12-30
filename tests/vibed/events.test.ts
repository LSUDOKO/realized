import { expect, it } from "vitest";
import { parseEvent } from "@/adapters/vibed/wire";
import { parseUsd } from "@/domain/money";

const event = { id: "evt_purchase", type: "card.transaction", livemode: false };
const data = {
  card_id: "test",
  merchant: "Demo shop",
  status: "success",
  amount_usd: 12.5,
};
it("distinguishes signed credit flags from transaction list signs", () => {
  for (const credit of [true, false]) {
    expect(
      parseEvent({ ...event, data: { ...data, is_credit: credit } }),
    ).toMatchObject({
      type: "card.notice",
      amount: parseUsd(credit ? 12.5 : -12.5),
    });
  }
});
it("refuses missing direction or pending notices", () => {
  expect(() => parseEvent({ ...event, data })).toThrow();
  expect(() =>
    parseEvent({
      ...event,
      data: { ...data, is_credit: false, status: "pending" },
    }),
  ).toThrow();
});
