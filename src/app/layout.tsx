import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, IBM_Plex_Mono } from "next/font/google";
import { Header } from "@/ui/header";
import { WalletProvider } from "@/ui/wallet";
import "./globals.css";

const grotesk = Hanken_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  weight: ["400", "500", "600"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Realized", template: "%s · Realized" },
  description:
    "A Solana trading app where profit counts only once it is spent with a virtual card.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dedbd0" },
    { media: "(prefers-color-scheme: dark)", color: "#121110" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${grotesk.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
        >
          Skip to the content
        </a>
        <WalletProvider>
          <Header />
          <div
            id="main"
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:py-12"
          >
            {children}
          </div>
        </WalletProvider>
        <footer className="border-t border-dashed border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-6 text-sm text-faded">
            <p>
              Realized never holds your keys or your funds. Your wallet signs
              every trade and every transfer.
            </p>
            <p>
              Built on the Vibed Terminal API and Cards API. Realized shows what
              happened. It gives no investment advice.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
