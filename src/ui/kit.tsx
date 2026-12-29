import Link from "next/link";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Art, type ArtName } from "./art";

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/** A glass panel. `lit` marks the one that matters most on the screen. */
export function Sheet({
  children,
  lit = false,
  feed = false,
  className,
  ...rest
}: {
  children: ReactNode;
  lit?: boolean;
  feed?: boolean;
  className?: string;
} & Omit<ComponentProps<"div">, "className" | "children">) {
  return (
    <div className={cx(feed && "feed", className)} {...rest}>
      <div className={cx("sheet px-5 py-5 sm:px-6", lit && "sheet-lit")}>
        {children}
      </div>
    </div>
  );
}

export function Rule({ className }: { className?: string }) {
  return <hr className={cx("rule my-3", className)} />;
}

/** One line of a receipt: a label, a dotted leader, an amount. */
export function Line({
  label,
  children,
  strong = false,
  accent = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
  accent?: boolean;
}) {
  return (
    <div
      className={cx(
        "flex items-baseline gap-2 py-1",
        strong && "font-semibold",
      )}
    >
      <span className="shrink-0 text-sm">{label}</span>
      <span className="leader" aria-hidden="true" />
      <span
        className={cx(
          "num shrink-0 text-right text-sm",
          accent && "text-accent",
          strong && "text-base",
        )}
      >
        {children}
      </span>
    </div>
  );
}

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";
const TONES = {
  ink: "bg-ink text-void transition-colors hover:bg-white",
  glow: "btn-glow",
  quiet:
    "border border-line bg-white/5 text-ink transition-colors hover:border-accent hover:bg-white/10",
};

export function Btn({
  tone = "ink",
  className,
  ...rest
}: { tone?: keyof typeof TONES } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cx(BUTTON, TONES[tone], className)}
      {...rest}
    />
  );
}

export function BtnLink({
  tone = "ink",
  className,
  ...rest
}: { tone?: keyof typeof TONES } & ComponentProps<typeof Link>) {
  return <Link className={cx(BUTTON, TONES[tone], className)} {...rest} />;
}

/** What failed, whether money moved, what to do next. Or a plain notice. */
export function Note({
  tone = "info",
  children,
}: {
  tone?: "info" | "error";
  children: ReactNode;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "rounded-xl border px-4 py-3 text-sm",
        tone === "error"
          ? "border-danger/60 bg-danger/10"
          : "border-accent/40 bg-accent/10",
      )}
    >
      {children}
    </p>
  );
}

/** A small label over a heading. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="num flex items-center gap-2 text-xs uppercase tracking-widest text-accent">
      <span className="h-px w-6 bg-accent" aria-hidden="true" />
      {children}
    </p>
  );
}

/** The top of a page: its name, one line, and a lit object. */
export function PageTitle({
  children,
  lead,
  art,
}: {
  children: ReactNode;
  lead?: ReactNode;
  art?: ArtName;
}) {
  return (
    <header className="sheet page-title relative mb-8 overflow-hidden px-6 py-8 sm:px-10 sm:py-12">
      <div className="floor" aria-hidden="true" />
      {art ? (
        <Art
          name={art}
          eager
          className="floating absolute top-1/2 right-1 -mt-14 h-28 w-28 opacity-90 sm:right-10 sm:-mt-24 sm:h-48 sm:w-48 sm:opacity-100"
        />
      ) : null}
      <div className="relative max-w-[67%] sm:max-w-[58%]">
        <h1 className="display arrive text-4xl sm:text-6xl">{children}</h1>
        {lead ? (
          <p
            className="arrive mt-3 max-w-[52ch] text-faded"
            style={{ "--i": 1 } as CSSProperties}
          >
            {lead}
          </p>
        ) : null}
      </div>
    </header>
  );
}

export { cx };
