import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/** A sheet of receipt paper. `torn` tears the bottom edge. */
export function Sheet({
  children,
  torn = false,
  feed = false,
  className,
  ...rest
}: {
  children: ReactNode;
  torn?: boolean;
  feed?: boolean;
  className?: string;
} & Omit<ComponentProps<"div">, "className" | "children">) {
  return (
    <div className={cx("sheet-wrap", feed && "feed", className)} {...rest}>
      <div className={cx("sheet px-5 py-5 sm:px-6", torn && "sheet-torn")}>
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
          accent && "text-red",
          strong && "text-base",
        )}
      >
        {children}
      </span>
    </div>
  );
}

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const TONES = {
  ink: "bg-ink text-paper hover:bg-ink/85",
  red: "bg-red text-on-red hover:bg-red/90",
  quiet: "border border-ink/60 text-ink hover:bg-ink/8",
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
        "border-l-4 bg-paper px-3 py-2 text-sm",
        tone === "error" ? "border-red" : "border-ink/50",
      )}
    >
      {children}
    </p>
  );
}

export function PageTitle({
  children,
  lead,
}: {
  children: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <header className="mb-6">
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
        {children}
      </h1>
      {lead ? <p className="mt-2 max-w-[60ch] text-faded">{lead}</p> : null}
    </header>
  );
}

export { cx };
