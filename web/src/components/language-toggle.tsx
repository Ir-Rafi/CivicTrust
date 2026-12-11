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
function useLanguageSwitch() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  function switchTo(next: Lang) {
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
    document.documentElement.lang = next;
    startTransition(() => {
      router.refresh();
    });
  }
  return { pending, switchTo };
}

export function LanguageToggle({ lang, label, short }: { lang: Lang; label: string; short: string }) {
  const { pending, switchTo } = useLanguageSwitch();
  return (
    <button
      type="button"
      onClick={() => switchTo(lang === "bn" ? "en" : "bn")}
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

/** Two-button EN | বাং switch, used inside the sign-in card. */
export function LanguageSegment({ lang }: { lang: Lang }) {
  const { pending, switchTo } = useLanguageSwitch();
  const options: { value: Lang; label: string; name: string }[] = [
    { value: "en", label: "EN", name: "English" },
    { value: "bn", label: "বাং", name: "বাংলা" },
  ];
  return (
    <div className="lang-segment" role="group" aria-busy={pending || undefined}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          lang={o.value}
          aria-label={o.name}
          aria-pressed={lang === o.value}
          disabled={pending}
          onClick={() => lang !== o.value && switchTo(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
