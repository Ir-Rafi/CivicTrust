"use client";

import type { ReactNode } from "react";

/**
 * A button whose fill collapses into a progress bar while its action runs. The bar sweeps rather
 * than fills: the browser cannot see how far the server is, so it never shows a made-up percentage.
 */
export function ProgressButton({
  pending,
  busyLabel,
  className = "",
  onClick,
  children,
}: {
  pending: boolean;
  busyLabel: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <button
        type="button"
        className={`btn btn-filled progress-btn ${className}`}
        data-progress={pending ? "" : undefined}
        aria-busy={pending || undefined}
        disabled={pending}
        onClick={onClick}
      >
        <span className="progress-fill" aria-hidden="true" />
        <span className="progress-label">{pending ? busyLabel : children}</span>
      </button>
      <span className="sr-only" role="status">
        {pending ? busyLabel : ""}
      </span>
    </>
  );
}
