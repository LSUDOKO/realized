/** Sends a short text alert to a trader. */
export interface Notifier {
  send(chatId: string, text: string): Promise<void>;
}
