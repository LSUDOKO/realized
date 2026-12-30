import { describe, expect, it } from "vitest";
import { part } from "../worker/range";

const file = () => new Response("0123456789", { headers: { etag: "a" } });

describe("part of a file", () => {
  it.each([
    ["bytes=0-1", "01", "bytes 0-1/10"],
    ["bytes=4-", "456789", "bytes 4-9/10"],
    ["bytes=8-99", "89", "bytes 8-9/10"],
    ["bytes=-3", "789", "bytes 7-9/10"],
    ["bytes=-99", "0123456789", "bytes 0-9/10"],
  ])("answers %s with %s", async (range, body, header) => {
    const answer = await part(file(), range);
    expect(answer.status).toBe(206);
    expect(answer.headers.get("content-range")).toBe(header);
    expect(answer.headers.get("content-length")).toBe(String(body.length));
    expect(answer.headers.get("etag")).toBe("a");
    expect(await answer.text()).toBe(body);
  });

  it("refuses a part past the end", async () => {
    const answer = await part(file(), "bytes=10-");
    expect(answer.status).toBe(416);
    expect(answer.headers.get("content-range")).toBe("bytes */10");
  });

  it.each([
    "bytes=0-1,4-5",
    "bytes=-",
    "lines=1-2",
  ])("sends the whole file for %s", async (range) => {
    const answer = await part(file(), range);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("0123456789");
  });

  it("leaves a missing file missing", async () => {
    const missing = new Response("no", { status: 404 });
    expect((await part(missing, "bytes=0-1")).status).toBe(404);
  });
});
