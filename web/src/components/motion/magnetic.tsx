"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

/** How much of the pointer's distance from the centre the button follows, and the most it moves. */
const PULL = 0.22;
const MAX_PX = 8;

const clamp = (v: number) => Math.max(-MAX_PX, Math.min(MAX_PX, v));

/** Pulls its button slightly toward the mouse. For one main call to action, not for every button. */
export function Magnetic({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLSpanElement>(null);

  function onPointerMove(e: PointerEvent<HTMLSpanElement>) {
    if (e.pointerType !== "mouse" || !inner.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Measured on the outer element, which does not move, so the pull cannot feed back on itself.
    const box = e.currentTarget.getBoundingClientRect();
    const x = clamp((e.clientX - box.left - box.width / 2) * PULL);
    const y = clamp((e.clientY - box.top - box.height / 2) * PULL);
    inner.current.style.transform = `translate(${x}px, ${y}px)`;
  }
  function onPointerLeave() {
    if (inner.current) inner.current.style.transform = "";
  }

  return (
    <span className="magnetic" onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <span ref={inner} className="magnetic-inner">
        {children}
      </span>
    </span>
  );
}
