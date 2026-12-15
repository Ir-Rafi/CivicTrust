import type { Metadata, Viewport } from "next";
import { Hind_Siliguri, Poppins } from "next/font/google";
import { Suspense } from "react";
import { AppFooter, AppHeader, AppHeaderFallback } from "@/components/app-header";
import { VisitAnalytics } from "@/components/visit-analytics";
import "./globals.css";

// Pitch-deck typography: Hind Siliguri for Bangla and Poppins for Latin display + UI text.
const bengali = Hind_Siliguri({
  variable: "--font-bengali",
  subsets: ["bengali"],
  weight: ["400", "500", "600", "700"],
  preload: false,
  adjustFontFallback: false,
  fallback: [],
});

const display = Poppins({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const latin = Poppins({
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
  themeColor: "#0B6E3F",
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
        <VisitAnalytics />
      </body>
    </html>
  );
}
