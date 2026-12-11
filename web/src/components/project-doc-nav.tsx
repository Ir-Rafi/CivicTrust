import { IntentLink } from "@/components/intent-link";
import { dict, type Lang } from "@/lib/i18n";

const pages = [
  { href: "/docs", label: "docs" },
  { href: "/architecture", label: "architecture" },
  { href: "/data", label: "data" },
  { href: "/security", label: "security" },
  { href: "/model-card", label: "modelCard" },
  { href: "/impact", label: "impact" },
] as const;

export function ProjectDocNav({ current, lang }: { current: (typeof pages)[number]["href"]; lang: Lang }) {
  const labels = dict(lang).nav;
  return (
    <nav className="project-doc-nav" aria-label={lang === "en" ? "Project documentation" : "প্রকল্পের নথি"}>
      {pages.map(({ href, label }) => (
        <IntentLink key={href} href={href} aria-current={href === current ? "page" : undefined}>
          {labels[label]}
        </IntentLink>
      ))}
    </nav>
  );
}
