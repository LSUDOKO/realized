import { describe, expect, it } from "vitest";
import {
  cardId,
  loadId,
  newCardId,
  newLoadId,
  newSweepId,
  newUserId,
  sweepId,
  userId,
} from "@/domain/ids";

describe("ids", () => {
  it("makes ids with a prefix that says what they are", () => {
    expect(newUserId()).toMatch(/^usr_[0-9a-f]{32}$/);
    expect(newCardId()).toMatch(/^crd_[0-9a-f]{32}$/);
    expect(newSweepId()).toMatch(/^swp_[0-9a-f]{32}$/);
    expect(newLoadId()).toMatch(/^lod_[0-9a-f]{32}$/);
  });

  it("makes a new id every time", () => {
    expect(newSweepId()).not.toBe(newSweepId());
  });

  it("accepts an id of its own kind", () => {
    const id = newUserId();
    expect(userId(id)).toBe(id);
  });

  it.each([
    ["a card id as a user id", () => userId(newCardId())],
    ["a user id as a card id", () => cardId(newUserId())],
    ["a load id as a sweep id", () => sweepId(newLoadId())],
    ["an empty load id", () => loadId("")],
    ["a prefix with nothing after it", () => userId("usr_")],
  ])("rejects %s", (_name, make) => {
    expect(make).toThrow();
  });
});
