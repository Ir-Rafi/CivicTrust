import type { Metadata, Viewport } from "next";
import { Baloo_Da_2, Noto_Sans, Noto_Sans_Bengali } from "next/font/google";
import { Suspense } from "react";
import { AppFooter, AppHeader, AppHeaderFallback } from "@/components/app-header";
import "./globals.css";

// Bengali subset only, no metric fallback: Latin text falls through to Segoe UI / system-ui,
// matching the design's font stack.
const bengali = Noto_Sans_Bengali({
  variable: "--font-bengali",
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
  adjustFontFallback: false,
  fallback: [],
});

// Headings: one rounded family that covers both Bangla and English, so a Bangla title and its
// English twin look like the same product.
const display = Baloo_Da_2({
  variable: "--font-display",
  subsets: ["bengali", "latin"],
  weight: ["500", "600", "700", "800"],
});

// Body text in English: Noto Sans, the Latin sibling of Noto Sans Bengali.
const latin = Noto_Sans({
  variable: "--font-latin",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "CivicTrust",
  description: "Citizens report road and garbage problems; AI ranks them and verifies every repair before the job closes.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#17804a",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: browser extensions (Grammarly and others) add attributes to <html> and
    // <body> before React hydrates. It applies to these two elements' own attributes only.
    <html lang="bn" className={`${bengali.variable} ${display.variable} ${latin.variable} h-full`} suppressHydrationWarning>
      <body className="flex min-h-full flex-col" suppressHydrationWarning>
        {/* Apply the saved theme before paint so there's no light flash. An explicit ct_theme cookie
            wins; otherwise the CSS prefers-color-scheme media query follows the OS. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var m=document.cookie.match(/(?:^|; )ct_theme=(light|dark)/);if(m)document.documentElement.setAttribute('data-theme',m[1]);}catch(e){}})();",
          }}
        />
        <Suspense fallback={<AppHeaderFallback />}>
          <AppHeader />
        </Suspense>
        <main className="container flex-1" style={{ paddingTop: 24 }}>
          {children}
        </main>
        <Suspense>
          <AppFooter />
        </Suspense>
      </body>
    </html>
  );
}
