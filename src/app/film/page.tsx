import type { Metadata } from "next";
import { BtnLink } from "@/ui/kit";

export const metadata: Metadata = {
  title: "The film",
  description:
    "Realized in 93 seconds: why paper gains don't count, and how a trade pays for dinner.",
};

export default function FilmPage() {
  return (
    <main className="mx-auto max-w-6xl">
      <h1 className="metal text-4xl font-semibold tracking-tight sm:text-5xl">
        Realized in 93 seconds
      </h1>
      <p className="mt-4 mb-8 max-w-[60ch] text-faded">
        The market and the traders in the film are simulated. The virtual card
        run is recorded from this site on Vibed&rsquo;s sandbox, with test money
        and the waits cut.
      </p>
      <video
        controls
        playsInline
        preload="metadata"
        poster="/film.webp"
        width={1920}
        height={1080}
        className="sheet block h-auto w-full"
      >
        <source src="/film.mp4" type="video/mp4" />
        <track
          kind="captions"
          src="/film.vtt"
          srcLang="en"
          label="English"
          default
        />
      </video>
      <div className="mt-8 flex flex-wrap gap-3">
        <BtnLink href="/try" tone="glow">
          Run a real sandbox virtual card
        </BtnLink>
        <BtnLink href="/trade" tone="quiet">
          Open the terminal
        </BtnLink>
      </div>
    </main>
  );
}
