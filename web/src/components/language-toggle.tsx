"use client";

import { Globe, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Lang } from "@/lib/i18n";
import { COOKIE_MAX_AGE } from "@/lib/roles";

const LANG_COOKIE = "ct_lang";

/**
 * Sets the language cookie directly in the browser and refreshes the current RSC tree in one
 * round-trip (instead of a Server Action POST + 303 redirect + GET), with instant pending state.
 */
export function LanguageToggle({ lang, label, short }: { lang: Lang; label: string; short: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next: Lang = lang === "bn" ? "en" : "bn";
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
    document.documentElement.lang = next;
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-busy={pending || undefined}
      className="lang-pill-btn"
      aria-label={label}
    >
      {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Globe size={16} aria-hidden />}
      <span className="lang-full">{label}</span>
      <span className="lang-short" aria-hidden>
        {short}
      </span>
    </button>
  );
}
