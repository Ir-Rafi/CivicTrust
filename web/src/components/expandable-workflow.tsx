"use client";

import { Download, Maximize2, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import type { Lang } from "@/lib/i18n";

export function ExpandableWorkflow({ lang, children }: { lang: Lang; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const en = lang === "en";
  const src = `/diagrams/civictrust-repair-workflow-${lang}.svg`;
  const diagram = (
    <div className="workflow-artwork" tabIndex={0} role="region" aria-label={en ? "Workflow diagram" : "কাজের ধাপের চিত্র"}>
      {/* Light and dark artwork; globals.css shows the one matching the site theme. */}
      {["", "-dark"].map((theme) => (
        // eslint-disable-next-line @next/next/no-img-element -- display the original vector artwork
        <img
          key={theme}
          className={theme ? "diagram-dark" : "diagram-light"}
          src={`/diagrams/civictrust-repair-workflow-${lang}${theme}.svg`}
          width={1534}
          height={435}
          alt={en ? "Six steps from reporting to publishing a verified repair" : "রিপোর্ট থেকে যাচাই করা মেরামতের তথ্য প্রকাশ পর্যন্ত ছয়টি ধাপ"}
        />
      ))}
    </div>
  );

  return (
    <>
      <div className="workflow-actions">
        <button type="button" className="btn btn-outlined btn-sm" onClick={() => dialog.current?.showModal()}>
          <Maximize2 size={16} aria-hidden="true" />
          {en ? "Expand diagram" : "ডায়াগ্রাম বড় করে দেখুন"}
        </button>
        <a className="btn btn-outlined btn-sm" href={src} download>
          <Download size={16} aria-hidden="true" />
          {en ? "Download diagram (SVG)" : "ডায়াগ্রাম ডাউনলোড করুন (SVG)"}
        </a>
        <a className="btn btn-outlined btn-sm" href={`/diagrams/civictrust-architecture-${lang}.png`} download>
          <Download size={16} aria-hidden="true" />
          {en ? "Download diagram (PNG)" : "ডায়াগ্রাম ডাউনলোড করুন (PNG)"}
        </a>
      </div>
      {diagram}
      <div className="sr-only">{children}</div>
      <dialog ref={dialog} className="workflow-dialog prose-doc" aria-labelledby={titleId}>
        <header className="workflow-dialog-header">
          <h2 id={titleId}>{en ? "Issue-to-repair workflow" : "রিপোর্ট থেকে মেরামত"}</h2>
          <form method="dialog">
            <button type="submit" className="btn btn-outlined btn-sm">
              <X size={16} aria-hidden="true" />
              {en ? "Close" : "বন্ধ করুন"}
            </button>
          </form>
        </header>
        {diagram}
      </dialog>
    </>
  );
}
