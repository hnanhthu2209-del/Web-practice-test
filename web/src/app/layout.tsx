// Root layout for every page. No custom webfont is loaded here on purpose —
// PRD §5 requires Arial everywhere with "no exceptions, no per-component
// overrides", so the font comes from globals.css's system-Arial stack
// instead of next/font. Don't reintroduce a Google Font here.
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Thế Giới Của Loài Bò",
  description: "FPT practice-test trainer — shared, cloud-backed rewrite of the ÔnThi prototype.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        {/* Renders nothing on /login — SiteHeader checks the session itself. */}
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
