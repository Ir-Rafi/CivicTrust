"use client";

import { useEffect, useRef } from "react";

/**
 * The underline that glides to the current tab. Put it last inside a nav of links that mark the
 * open one with `aria-current`. It follows that attribute, so the bar always shows the page the
 * server rendered, never a guess. Without JavaScript the link's own CSS border shows instead.
 */
export function GlideIndicator() {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const bar = ref.current;
    const nav = bar?.parentElement;
    if (!bar || !nav) return;
    let placed = false;

    function place() {
      if (!bar || !nav) return;
      const active = nav.querySelector<HTMLElement>("a[aria-current]");
      if (!active || active.offsetWidth === 0) {
        delete nav.dataset.glide;
        placed = false;
        return;
      }
      // The first placement jumps into position; only later moves glide.
      if (!placed) bar.style.transition = "none";
      bar.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop + active.offsetHeight - bar.offsetHeight}px) scaleX(${active.offsetWidth})`;
      nav.dataset.glide = "";
      if (!placed) {
        void bar.offsetWidth;
        bar.style.transition = "";
        placed = true;
      }
    }

    place();
    const current = new MutationObserver(place);
    current.observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
    // Language switches, web fonts and window resizes change the link widths.
    const size = new ResizeObserver(place);
    size.observe(nav);
    for (const link of nav.querySelectorAll("a")) size.observe(link);
    return () => {
      current.disconnect();
      size.disconnect();
      delete nav.dataset.glide;
    };
  }, []);

  return <span ref={ref} className="glide-indicator" aria-hidden="true" />;
}
