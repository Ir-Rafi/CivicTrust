"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

const HOLD_MS = 1000;

export type HoldLabels = {
  /** The button text; it should say that the button is held, e.g. "Hold to release payment". */
  hold: string;
  /** Shown after a short press. */
  hint: string;
  /** Shown when assistive technology activates the button, which cannot hold. */
  again: string;
};

/**
 * Hold to confirm, for actions that cannot be undone. Mouse, touch, Space and Enter all hold.
 * Voice control and screen readers send a bare click with no press, so they get two steps instead.
 */
export function HoldButton({ labels, pending, onConfirm }: { labels: HoldLabels; pending: boolean; onConfirm: () => void }) {
  const [holding, setHolding] = useState(false);
  const [note, setNote] = useState<"hint" | "again" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function stop() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function start() {
    if (pending || timer.current) return;
    setNote(null);
    setHolding(true);
    timer.current = setTimeout(() => {
      stop();
      onConfirm();
    }, HOLD_MS);
  }
  /** Let go too early: nothing happens, and the note says why. */
  function release() {
    if (!timer.current) return;
    stop();
    setNote("hint");
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button === 0) start();
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault(); // no click from the keyboard: the hold decides
    if (!e.repeat) start();
  }
  function onKeyUp(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    release();
  }
  function onClick(e: MouseEvent) {
    if (e.detail !== 0) return; // a real press, already handled above
    if (note !== "again") return setNote("again");
    setNote(null);
    onConfirm();
  }

  return (
    <div>
      <button
        type="button"
        className="btn btn-filled btn-sm hold-btn"
        style={{ "--hold-ms": `${HOLD_MS}ms` } as CSSProperties}
        data-holding={holding ? "" : undefined}
        disabled={pending}
        aria-busy={pending || undefined}
        onPointerDown={onPointerDown}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={release}
        onClick={onClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        <span className="hold-fill" aria-hidden="true" />
        <span className="hold-label">{labels.hold}</span>
      </button>
      <p className="label-small hold-note" role="status">
        {note && labels[note]}
      </p>
    </div>
  );
}
