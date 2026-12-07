import Link from "next/link";
import { dict, type Lang } from "@/lib/i18n";

export function LoginUnavailable({ lang, title }: { lang: Lang; title: string }) {
  return (
    <section className="card card-low stack" style={{ maxWidth: 560 }}>
      <h1 className="headline-small">{title}</h1>
      <p>{lang === "en" ? "This workspace requires an existing session." : "এই কর্মক্ষেত্রের জন্য একটি সক্রিয় সেশন প্রয়োজন।"}</p>
      <Link className="text-link" href="/public">{dict(lang).roles.public}</Link>
    </section>
  );
}
