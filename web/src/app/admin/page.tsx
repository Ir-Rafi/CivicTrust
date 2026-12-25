import { Suspense } from "react";
import { signOut } from "@/app/actions/auth";
import { AddOrganisationForm, CreateStaffForm, OrganisationToggle, StaffEditor } from "@/components/admin/admin-forms";
import { SignInPanel } from "@/components/auth/sign-in-panel";
import { HandoffSuspense } from "@/components/motion/handoff-suspense";
import { AsymmetricSkeleton, CardSkeleton } from "@/components/skeletons";
import { listOrganisations, listStaffAccounts, type Organisation } from "@/lib/admin";
import { isAdmin } from "@/lib/auth/permissions";
import { authConfigured, googleSignInEnabled } from "@/lib/env";
import { dateOnly } from "@/lib/format";
import { dict, fill, type Lang } from "@/lib/i18n";
import { getSession } from "@/lib/session";

export default function AdminPage() {
  return (
    <Suspense fallback={<AsymmetricSkeleton />}>
      <AdminView />
    </Suspense>
  );
}

async function AdminView() {
  const { lang, staff } = await getSession();
  const t = dict(lang);
  if (!isAdmin(staff)) {
    if (staff) {
      return (
        <div className="card card-low stack" style={{ maxWidth: 560, gap: 12 }}>
          <h1 className="headline-small">{t.admin.title}</h1>
          <p className="body-medium">
            {fill(t.auth.wrongRole, { name: staff.name, role: t.admin.roleNames[staff.role], wanted: t.admin.roleNames.admin })}
          </p>
          <form action={signOut}>
            <button type="submit" className="btn btn-tonal">
              {t.auth.signOut}
            </button>
          </form>
        </div>
      );
    }
    return (
      <SignInPanel
        labels={t.auth}
        eyebrow={t.admin.roleNames.admin}
        blurb={t.admin.subtitle}
        enabled={authConfigured()}
        google={googleSignInEnabled()}
      />
    );
  }

  return (
    <div className="stack" style={{ gap: 24 }}>
      <section>
        <h1 className="headline-medium">{t.admin.title}</h1>
        <p className="body-medium" style={{ maxWidth: 760, marginTop: 6 }}>
          {t.admin.subtitle}
        </p>
        <p className="label-small" style={{ marginTop: 6 }}>
          {t.auth.signedInAs}: {staff.name}
        </p>
      </section>
      <HandoffSuspense fallback={<CardSkeleton height={300} />}>
        <Accounts lang={lang} selfId={staff.userId} />
      </HandoffSuspense>
    </div>
  );
}

async function Accounts({ lang, selfId }: { lang: Lang; selfId: string }) {
  const t = dict(lang);
  const [accounts, orgs] = await Promise.all([listStaffAccounts(), listOrganisations()]);
  const orgName = (a: { contractorId: number | null; ngoId: number | null }) =>
    a.contractorId ? orgs.contractors.find((o) => o.id === a.contractorId)?.name : a.ngoId ? orgs.ngos.find((o) => o.id === a.ngoId)?.name : null;

  return (
    <>
      <div className="asymmetric-grid">
        <section className="card">
          <h2 className="headline-small">{t.admin.staffTitle}</h2>
          {accounts.length === 0 ? (
            <p className="body-medium" style={{ marginTop: 8 }}>
              {t.admin.none}
            </p>
          ) : (
            <ul className="stack" style={{ gap: 10, marginTop: 12 }}>
              {accounts.map((a) => (
                <li key={a.userId} className="panel stack" style={{ gap: 6 }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="title-medium">
                      {a.name}
                      {a.userId === selfId ? ` (${t.admin.you})` : ""}
                    </span>
                    <span className={`tag ${a.active ? "verified" : "rejected"}`}>{a.active ? t.admin.active : t.admin.inactive}</span>
                  </div>
                  <p className="label-small">
                    {a.email} · {t.admin.roleNames[a.role]}
                    {orgName(a) ? ` · ${orgName(a)}` : ""} · {dateOnly(a.createdAt, lang)}
                  </p>
                  <StaffEditor
                    labels={t.admin}
                    orgs={orgs}
                    item={{ userId: a.userId, name: a.name, role: a.role, orgId: a.contractorId ?? a.ngoId, active: a.active }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card card-high">
          <h2 className="headline-small">{t.admin.addStaff}</h2>
          <p className="label-small" style={{ margin: "6px 0 12px" }}>
            {t.admin.addStaffNote}
          </p>
          <CreateStaffForm labels={t.admin} orgs={orgs} />
        </section>
      </div>

      <div className="asymmetric-grid">
        <section className="card">
          <h2 className="headline-small">{t.admin.orgsTitle}</h2>
          <p className="label-small" style={{ marginTop: 4 }}>
            {t.admin.orgInactiveNote}
          </p>
          <OrgList title={t.admin.contractors} type="contractor" items={orgs.contractors} lang={lang} />
          <OrgList title={t.admin.ngos} type="ngo" items={orgs.ngos} lang={lang} />
        </section>
        <section className="card card-high">
          <h2 className="headline-small">{t.admin.addOrg}</h2>
          <div style={{ marginTop: 12 }}>
            <AddOrganisationForm labels={t.admin} />
          </div>
        </section>
      </div>
    </>
  );
}

function OrgList({ title, type, items, lang }: { title: string; type: "contractor" | "ngo"; items: Organisation[]; lang: Lang }) {
  const t = dict(lang);
  return (
    <div style={{ marginTop: 14 }}>
      <div className="title-medium">{title}</div>
      {items.length === 0 ? (
        <p className="body-medium">{t.admin.none}</p>
      ) : (
        <ul className="stack" style={{ gap: 8, marginTop: 8 }}>
          {items.map((o) => (
            <li key={o.id} className="panel flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="body-medium" style={{ fontWeight: 600 }}>
                  {o.name}
                </span>
                {o.detail ? <span className="label-small"> · {o.detail}</span> : null}
                {!o.active ? <span className="tag rejected" style={{ marginLeft: 8 }}>{t.admin.inactive}</span> : null}
              </span>
              <OrganisationToggle labels={t.admin} type={type} id={o.id} active={o.active} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
