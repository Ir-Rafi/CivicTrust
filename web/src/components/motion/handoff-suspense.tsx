"use client";

import { Suspense, useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

const noopSubscribe = () => () => {};

/**
 * Drop-in for `<Suspense fallback>` that crossfades the skeleton into the content instead of
 * swapping them in one frame. The same skeleton is drawn once more over the arriving content and
 * dissolves. When the content was ready at once and no skeleton was shown, nothing animates.
 */
export function HandoffSuspense({ fallback, children }: { fallback: ReactNode; children: ReactNode }) {
  const skeletonShown = useRef(false);
  const markShown = useCallback(() => {
    skeletonShown.current = true;
  }, []);
  const wasShown = useCallback(() => skeletonShown.current, []);
  return (
    <Suspense
      fallback={
        <>
          <OnMount run={markShown} />
          {fallback}
        </>
      }
    >
      <Handoff ghost={fallback} wasShown={wasShown}>
        {children}
      </Handoff>
    </Suspense>
  );
}

function OnMount({ run }: { run: () => void }) {
  useLayoutEffect(run, [run]);
  return null;
}

function Handoff({ ghost, wasShown, children }: { ghost: ReactNode; wasShown: () => boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  // True only while hydrating streamed HTML: there the skeleton was on screen before React ran,
  // and the CSS animation has already started.
  const hydrating = useSyncExternalStore(noopSubscribe, () => false, () => true);
  const [streamed] = useState(hydrating);

  useLayoutEffect(() => {
    if (!streamed && !wasShown()) root.current?.setAttribute("data-settled", "");
  }, [streamed, wasShown]);

  return (
    <div ref={root} className="handoff">
      <div className="handoff-body">{children}</div>
      {/* Once settled it stays settled, so returning to a kept page does not replay it. */}
      <div
        className="handoff-ghost"
        aria-hidden="true"
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget) root.current?.setAttribute("data-settled", "");
        }}
      >
        {ghost}
      </div>
    </div>
  );
}
