// Root layout for every page, and where the app's two typefaces are loaded.
//
// This deliberately replaces PRD §5's original "Arial everywhere, no
// exceptions" rule, which predates the design in design-con-bo.html: Baloo 2
// carries the playful display voice the design is built around, and Be
// Vietnam Pro is drawn for Vietnamese — which is what the questions are
// actually written in, and what a bare Arial stack left to whatever the
// reader's system happened to have.
//
// next/font downloads and self-hosts both at build time, so there is no
// request to Google at runtime and no layout shift while they load. The
// families are exposed as CSS variables rather than a className, because
// globals.css maps them onto --font-display / --font-sans, which is what the
// components use.
import type { Metadata } from "next";
import { Baloo_2, Be_Vietnam_Pro } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const baloo = Baloo_2({
  // "vietnamese" is not optional here: without it every ề, ữ and ọ in the
  // app's own name falls back to a different font mid-word.
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["500", "700", "800"],
  variable: "--font-baloo",
  display: "swap",
});

const beVietnam = Be_Vietnam_Pro({
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-be-vietnam",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Thế Giới Của Loài Bò",
  description: "FPT practice-test trainer — shared, cloud-backed rewrite of the ÔnThi prototype.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${baloo.variable} ${beVietnam.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* Renders nothing on /login — SiteHeader checks the session itself. */}
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
