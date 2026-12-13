"use client";

import { useEffect } from "react";

/**
 * Progressive scroll-triggered staggered entrances for homepage elements marked [data-reveal].
 * Elements remain visible at rest so content is never hidden without JS or under reduced motion.
 */
export function HomeScrollReveal() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (targets.length === 0) return;

    const seen = new WeakSet<HTMLElement>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          if (seen.has(el)) continue;
          seen.add(el);
          io.unobserve(el);

          const delay = Number(el.dataset.revealDelay ?? 0);
          el.animate(
            [
              { opacity: 0.18, transform: "translateY(18px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            {
              duration: 560,
              delay,
              easing: "cubic-bezier(0.16, 1, 0.3, 1)",
              fill: "both",
            },
          );
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -24px 0px" },
    );

    for (const el of targets) io.observe(el);
    return () => io.disconnect();
  }, []);

  return null;
}
