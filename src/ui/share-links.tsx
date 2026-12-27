/** Opens a ready post. Nothing is sent until the person sends it. */
export function ShareLinks({ url, text }: { url: string; text: string }) {
  const query = (fields: Record<string, string>) =>
    new URLSearchParams(fields).toString();
  return (
    <p className="flex flex-wrap items-center gap-x-4 text-sm">
      <span className="text-faded">Share it</span>
      {[
        ["Post on X", `https://x.com/intent/post?${query({ text, url })}`],
        ["Send on Telegram", `https://t.me/share/url?${query({ url, text })}`],
      ].map(([label, href]) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center underline underline-offset-4"
        >
          {label}
        </a>
      ))}
    </p>
  );
}
