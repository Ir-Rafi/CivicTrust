"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ComponentProps } from "react";

// Leaflet touches `window` on import, so the map renders only in the browser.
const placeholder = () => <div className="skeleton" style={{ height: "100%", borderRadius: "var(--radius-m)" }} />;
const DensityMap = dynamic(() => import("./density-map"), {
  ssr: false,
  loading: placeholder,
});

export function DensityMapLazy(props: ComponentProps<typeof DensityMap>) {
  const frame = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "100px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <div ref={frame} className="h-full">{visible ? <DensityMap {...props} /> : placeholder()}</div>;
}
