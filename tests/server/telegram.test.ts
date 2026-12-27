import { describe, expect, it } from "vitest";
import {
  createTelegramNotifier,
  FakeNotifier,
} from "@/adapters/notifier/telegram";

describe("the Telegram notifier", () => {
  it("posts sendMessage with the chat and the text", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const notifier = createTelegramNotifier({
      token: "123:ABC",
      fetch: async (url, init) => {
        calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
        return Response.json({ ok: true });
      },
    });
    await notifier.send("424242", "WIF reached 2x");
    expect(calls).toEqual([
      {
        url: "https://api.telegram.org/bot123:ABC/sendMessage",
        body: {
          chat_id: "424242",
          text: "WIF reached 2x",
          disable_web_page_preview: true,
        },
      },
    ]);
  });

  it("throws without the bot token in the message when Telegram refuses", async () => {
    const notifier = createTelegramNotifier({
      token: "123:SECRET",
      fetch: async () =>
        Response.json(
          { ok: false, description: "chat not found" },
          { status: 400 },
        ),
    });
    const error = await notifier.send("1", "x").catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("chat not found");
    expect((error as Error).message).not.toContain("SECRET");
  });

  it("has a fake that records messages and can fail once", async () => {
    const fake = new FakeNotifier();
    await fake.send("1", "a");
    fake.failNext = true;
    await expect(fake.send("1", "b")).rejects.toThrow();
    await fake.send("1", "c");
    expect(fake.sent.map((m) => m.text)).toEqual(["a", "c"]);
  });
});
