import type { Lang } from "@/lib/i18n";

export function SystemDataFlow({ lang }: { lang: Lang }) {
  const src = "/diagrams/civictrust-data-flow.svg";
  return (
    <a href={src} className="system-data-flow">
      {/* eslint-disable-next-line @next/next/no-img-element -- serve the original vector diagram */}
      <img
        src={src}
        width={1360}
        height={900}
        loading="lazy"
        alt={lang === "en" ? "Open full-size system data flow diagram" : "পূর্ণ আকারে ইংরেজি তথ্যপ্রবাহের চিত্র খুলুন"}
      />
    </a>
  );
}
