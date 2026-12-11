import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { CardSkeleton } from "@/components/skeletons";
import { authConfigured, googleSignInEnabled } from "@/lib/env";
import { dict } from "@/lib/i18n";
import { STAFF_HOME } from "@/lib/auth/permissions";
import { getSession } from "@/lib/session";

const ERRORS = new Set(["invalid", "not_staff", "rate_limited", "not_configured", "google", "generic"]);

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <Suspense fallback={<div style={{ maxWidth: 920, margin: "0 auto" }}><CardSkeleton height={560} /></div>}>
      <SignInView searchParams={searchParams} />
    </Suspense>
  );
}

async function SignInView({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const [{ lang, staff }, query] = await Promise.all([getSession(), searchParams]);
  const t = dict(lang);
  if (staff) {
    return (
      <div className="card card-low stack" style={{ maxWidth: 560, gap: 12 }}>
        <h1 className="headline-small">{t.auth.title}</h1>
        <p className="body-medium">
          {t.auth.signedInAs}: {staff.name} ({t.admin.roleNames[staff.role]})
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href={STAFF_HOME[staff.role]} className="btn btn-filled">
            {t.admin.roleNames[staff.role]}
          </Link>
          <form action={signOut}>
            <button type="submit" className="btn btn-tonal">
              {t.auth.signOut}
            </button>
          </form>
        </div>
      </div>
    );
  }
  const error = typeof query.error === "string" && ERRORS.has(query.error) ? query.error : null;
  return (
    <SignInPanel
      lang={lang}
      labels={t.auth}
      enabled={authConfigured()}
      google={googleSignInEnabled()}
      initialError={error}
    />
  );
}
