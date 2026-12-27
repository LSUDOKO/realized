import type { Notifier } from "@/ports/notifier";

type Options = { token: string; fetch?: typeof fetch };

/** Telegram Bot API sendMessage. The token is part of the URL: never log it. */
export function createTelegramNotifier(options: Options): Notifier {
  const fetcher = options.fetch ?? fetch;
  return {
    async send(chatId, text) {
      const response = await fetcher(
        `https://api.telegram.org/bot${options.token}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
          }),
        },
      );
      if (response.ok) return;
      const body = (await response.json().catch(() => null)) as {
        description?: unknown;
      } | null;
      const reason =
        typeof body?.description === "string"
          ? body.description
          : "no reason given";
      throw new Error(
        `Telegram refused the message (${response.status}): ${reason}`,
      );
    },
  };
}

/** No bot token is set, so alerts stay in the app. */
export const silentNotifier: Notifier = {
  async send() {
    throw new Error("Telegram alerts are not set up on this server.");
  },
};

/** Records messages in memory. */
export class FakeNotifier implements Notifier {
  readonly sent: { chatId: string; text: string }[] = [];
  /** The next send throws, as Telegram being down would. */
  failNext = false;

  async send(chatId: string, text: string): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("Telegram is down");
    }
    this.sent.push({ chatId, text });
  }
}
