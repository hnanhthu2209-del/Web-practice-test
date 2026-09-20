// Root layout for every page, and where the app's one webfont is loaded.
//
// Baloo 2 is the display face and covers headings only — the app name, a
// section title, a figure the eye should land on. Body text is Arial, which
// is PRD §5's original rule and is set in globals.css with no download at
// all. Be Vietnam Pro was here for a while as the body face and was dropped:
// a rounded webfont is pleasant on a heading and tiring across a
// 50-question paper, and Arial already draws the maths symbols and the
// Vietnamese the questions are written in.
//
// next/font downloads and self-hosts Baloo at build time, so there is no
// request to Google at runtime and no layout shift while it loads. The
// family is exposed as a CSS variable rather than a className, because
// globals.css maps it onto --font-display, which is what the components use.
import type { Metadata } from "next";
import { Baloo_2 } from "next/font/google";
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

export const metadata: Metadata = {
  title: "Thế Giới Của Loài Bò",
  description: "FPT practice-test trainer — shared, cloud-backed rewrite of the ÔnThi prototype.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="vi"
      className={`${baloo.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* Renders nothing on /login — SiteHeader checks the session itself. */}
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
