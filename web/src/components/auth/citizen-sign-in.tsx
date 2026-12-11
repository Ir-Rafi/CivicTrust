"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signInWithGoogle } from "@/app/actions/auth";
import { GoogleMark, SignInShell, type ShellLabels } from "@/components/auth/sign-in-shell";
import type { SignInState } from "@/lib/auth/admit";
import type { Lang } from "@/lib/i18n";

/**
 * Citizens sign in with Google to report, so every report and every confirm/dispute is linked to
 * a real account. No email is sent and no password is stored. Viewing the public portal needs none.
 */
export function CitizenSignIn({
  lang,
  labels,
  enabled,
  initialError,
}: {
  lang: Lang;
  labels: ShellLabels & {
    title: string;
    intro: string;
    google: string;
    unavailable: string;
    browsePublic: string;
    staffPrompt: string;
    staffLink: string;
    errors: Record<string, string>;
  };
  enabled: boolean;
  initialError?: string | null;
}) {
  const [state, action, pending] = useActionState<SignInState, FormData>(signInWithGoogle, null);
  const error = state?.error ?? initialError ?? null;
  return (
    <SignInShell
      lang={lang}
      title={labels.title}
      intro={labels.intro}
      labels={labels}
      below={
        <>
          {labels.staffPrompt} <Link href="/sign-in">{labels.staffLink} →</Link>
        </>
      }
    >
      {error && (
        <p role="alert" className="signin-error">
          {labels.errors[error] ?? labels.errors.generic}
        </p>
      )}
      {enabled ? (
        <form action={action}>
          <input type="hidden" name="as" value="citizen" />
          <button type="submit" className="btn btn-filled btn-block" disabled={pending}>
            <span className="google-mark-chip">
              <GoogleMark />
            </span>
            {labels.google}
          </button>
        </form>
      ) : (
        <p className="body-medium">{labels.unavailable}</p>
      )}
      <p className="signin-help">
        <Link href="/public">{labels.browsePublic} →</Link>
      </p>
    </SignInShell>
  );
}
