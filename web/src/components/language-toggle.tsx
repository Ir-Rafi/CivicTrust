"use client";

import { Globe } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { setLanguage } from "@/app/actions/session";
import type { Lang } from "@/lib/i18n";

export function LanguageToggle({ lang, label, short }: { lang: Lang; label: string; short: string }) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  return (
    <form action={setLanguage}>
      <input type="hidden" name="lang" value={lang === "bn" ? "en" : "bn"} />
      <input type="hidden" name="back" value={query ? `${pathname}?${query}` : pathname} />
      <button type="submit" className="lang-pill-btn" aria-label={label}>
        <Globe size={16} aria-hidden />
        <span className="lang-full">{label}</span>
        <span className="lang-short" aria-hidden>
          {short}
        </span>
      </button>
    </form>
  );
}
