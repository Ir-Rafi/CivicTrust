"use client";

import { Download, Maximize2, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import type { Lang } from "@/lib/i18n";

export function ExpandableWorkflow({ lang, children }: { lang: Lang; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const en = lang === "en";

  return (
    <>
      <div className="workflow-actions">
        <button type="button" className="btn btn-outlined btn-sm" onClick={() => dialog.current?.showModal()}>
          <Maximize2 size={16} aria-hidden="true" />
          {en ? "Expand diagram" : "ডায়াগ্রাম বড় করে দেখুন"}
        </button>
        <a className="btn btn-outlined btn-sm" href={`/diagrams/civictrust-repair-workflow-${lang}.svg`} download>
          <Download size={16} aria-hidden="true" />
          {en ? "Download diagram (SVG)" : "ডায়াগ্রাম ডাউনলোড করুন (SVG)"}
        </a>
        <a className="btn btn-outlined btn-sm" href={`/diagrams/civictrust-architecture-${lang}.png`} download>
          <Download size={16} aria-hidden="true" />
          {en ? "Download diagram (PNG)" : "ডায়াগ্রাম ডাউনলোড করুন (PNG)"}
        </a>
      </div>
      {children}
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
        {children}
      </dialog>
    </>
  );
}
