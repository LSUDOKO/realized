import { expect, it } from "vitest";
import { parseToken } from "@/adapters/vibed/terminal-http";

it("reads the listing time independently of creation time and rank", () => {
  const listedAt = "2026-12-29T18:10:52.235+00:00";
  const token = {
    mint: "TestMint",
    stock: true,
    trendingRank: 3,
    createdAt: "2025-01-01T00:00:00Z",
  };
  expect(parseToken({ ...token, listedAt })).toMatchObject({
    stock: true,
    trendingRank: 3,
    listedAt: Date.parse(listedAt),
  });
  for (const value of [null, undefined, "unknown"])
    expect(parseToken({ ...token, listedAt: value }).listedAt).toBeNull();
});
