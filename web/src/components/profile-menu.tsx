"use client";

import { LogIn } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/actions/auth";

type MenuLink = { href: string; label: string };

/**
 * The account button in the header. Signed in: initials that open a card with the name, email,
 * role and organisation, the account's own pages and Sign out. Signed out: a Sign in button that
 * offers citizen and staff sign-in.
 */
export function ProfileMenu({
  account,
  links,
  labels,
}: {
  account: { name: string; email: string | null; role: string; organisation: string | null } | null;
  links: MenuLink[];
  labels: { menu: string; signIn: string; signOut: string; signedInAs: string };
}) {
  const [open, setOpen] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Close on outside tap or Escape, like the role menu.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (shellRef.current && !shellRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="profile-shell" ref={shellRef}>
      {account ? (
        <button
          ref={triggerRef}
          type="button"
          className="profile-avatar"
          aria-label={`${labels.menu}: ${account.name}`}
          aria-expanded={open}
          aria-controls="profile-menu"
          onClick={() => setOpen((v) => !v)}
        >
          {initials(account.name)}
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className="btn btn-tonal btn-sm profile-signin"
          aria-label={labels.signIn}
          aria-expanded={open}
          aria-controls="profile-menu"
          onClick={() => setOpen((v) => !v)}
        >
          <LogIn size={16} aria-hidden />
          <span className="profile-signin-text">{labels.signIn}</span>
        </button>
      )}
      {/* Always mounted so it can also animate out; while closed, CSS visibility keeps it unfocusable. */}
      <div id="profile-menu" className="profile-card" data-open={open ? "" : undefined}>
        {account && (
          <div className="profile-head">
            <span className="label-small">{labels.signedInAs}</span>
            <span className="title-medium profile-name">{account.name}</span>
            {account.email && <span className="label-small profile-email">{account.email}</span>}
            <span className="tag profile-role">
              {account.role}
              {account.organisation ? ` · ${account.organisation}` : ""}
            </span>
          </div>
        )}
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="profile-item" onClick={() => setOpen(false)}>
            {l.label}
          </Link>
        ))}
        {account && (
          <form action={signOut} onSubmit={() => setOpen(false)}>
            <button type="submit" className="profile-item profile-signout">
              {labels.signOut}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/** Up to two initials; Bangla and other scripts keep their first character. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const chars = parts.slice(0, 2).map((p) => Array.from(p)[0] ?? "");
  return chars.join("").toUpperCase() || "?";
}
