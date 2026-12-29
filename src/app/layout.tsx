import type { Metadata, Viewport } from "next";
import { Geist_Mono, Hanken_Grotesk } from "next/font/google";
import { Header } from "@/ui/header";
import { Logo } from "@/ui/logo";
import { WalletProvider } from "@/ui/wallet";
import "./globals.css";

const grotesk = Hanken_Grotesk({
  variable: "--font-grotesk",
  subsets: ["latin"],
});

const mono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Realized", template: "%s · Realized" },
  description:
    "A Solana trading app where profit counts only once it is spent with a virtual card.",
};

export const viewport: Viewport = {
  themeColor: "#03030d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${grotesk.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-ink focus:px-3 focus:py-2 focus:text-void"
        >
          Skip to the content
        </a>
        <WalletProvider>
          <Header />
          <div
            id="main"
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
          >
            {children}
          </div>
        </WalletProvider>
        <footer className="mt-16 border-t border-line">
          <div className="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-sm text-faded sm:px-6 md:grid-cols-[1fr_1.6fr]">
            <p className="flex items-center gap-2.5 text-lg font-semibold text-ink">
              <Logo className="h-8 w-8" />
              Realized
            </p>
            <div className="space-y-2">
              <p>
                Realized never holds your keys or your funds. Your wallet signs
                every trade and every transfer.
              </p>
              <p>
                Built on the Vibed Terminal API and Cards API. Realized shows
                what happened. It gives no investment advice.
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
