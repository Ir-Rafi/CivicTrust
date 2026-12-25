"use client";

import { useActionState, useState } from "react";
import {
  adminAddOrganisation,
  adminCreateStaff,
  adminResetPassword,
  adminSetOrganisationActive,
  adminUpdateStaff,
  type AdminResult,
} from "@/app/admin/actions";
import type { Dict } from "@/lib/i18n";

type Labels = Dict["admin"];
type Org = { id: number; name: string; active: boolean };
type Orgs = { contractors: Org[]; ngos: Org[] };
type Role = "officer" | "contractor" | "ngo" | "admin";
const ROLES: Role[] = ["officer", "contractor", "ngo", "admin"];

function Result({ state, saved }: { state: AdminResult; saved: string }) {
  if (!state) return null;
  return state.ok ? (
    <p className="label-small" role="status" style={{ color: "var(--md-primary)" }}>
      {saved}
    </p>
  ) : (
    <p className="label-small" role="alert" style={{ color: "var(--md-error)" }}>
      {state.error}
    </p>
  );
}

/** Role select plus the matching organisation select (contractors or NGOs, active ones only). */
function RoleAndOrg({ labels, orgs, role, setRole, orgId }: { labels: Labels; orgs: Orgs; role: Role; setRole: (r: Role) => void; orgId?: number | null }) {
  const list = role === "contractor" ? orgs.contractors : role === "ngo" ? orgs.ngos : [];
  return (
    <>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.role}</span>
        <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} className="input-filled">
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {labels.roleNames[r]}
            </option>
          ))}
        </select>
      </label>
      {list.length > 0 || role === "contractor" || role === "ngo" ? (
        <label className="input-field-group" style={{ marginBottom: 0 }}>
          <span className="input-field-label">{labels.organisation}</span>
          <select name="orgId" defaultValue={orgId ?? ""} required className="input-filled" key={role}>
            <option value="" disabled>
              {labels.chooseOrg}
            </option>
            {list
              .filter((o) => o.active || o.id === orgId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
        </label>
      ) : null}
    </>
  );
}

export function CreateStaffForm({ labels, orgs }: { labels: Labels; orgs: Orgs }) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(adminCreateStaff, null);
  const [role, setRole] = useState<Role>("officer");
  return (
    <form action={action} className="stack" style={{ gap: 10 }}>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.email}</span>
        <input name="email" type="email" required maxLength={254} autoComplete="off" className="input-filled" />
      </label>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.name}</span>
        <input name="name" required minLength={2} maxLength={80} autoComplete="off" className="input-filled" />
      </label>
      <RoleAndOrg labels={labels} orgs={orgs} role={role} setRole={setRole} />
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.passwordOptional}</span>
        <input name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" className="input-filled" />
      </label>
      <button type="submit" className="btn btn-filled" disabled={pending}>
        {labels.create}
      </button>
      <Result state={state} saved={labels.saved} />
    </form>
  );
}

export function StaffEditor({
  labels,
  orgs,
  item,
}: {
  labels: Labels;
  orgs: Orgs;
  item: { userId: string; name: string; role: Role; orgId: number | null; active: boolean };
}) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(adminUpdateStaff, null);
  const [pwState, pwAction, pwPending] = useActionState<AdminResult, FormData>(adminResetPassword, null);
  const [role, setRole] = useState<Role>(item.role);
  return (
    <details className="panel-outline" style={{ padding: 10 }}>
      <summary className="label-small" style={{ cursor: "pointer", fontWeight: 600 }}>
        {labels.edit}
      </summary>
      <form action={action} className="stack" style={{ gap: 8, marginTop: 8 }}>
        <input type="hidden" name="userId" value={item.userId} />
        <label className="input-field-group" style={{ marginBottom: 0 }}>
          <span className="input-field-label">{labels.name}</span>
          <input name="name" defaultValue={item.name} required minLength={2} maxLength={80} className="input-filled" />
        </label>
        <RoleAndOrg labels={labels} orgs={orgs} role={role} setRole={setRole} orgId={item.orgId} />
        <label className="flex items-center gap-2 body-medium">
          <input type="checkbox" role="switch" className="switch" name="active" defaultChecked={item.active} />
          {labels.active}
        </label>
        <button type="submit" className="btn btn-tonal btn-sm" disabled={pending}>
          {labels.save}
        </button>
        <Result state={state} saved={labels.saved} />
      </form>
      <form action={pwAction} className="stack" style={{ gap: 8, marginTop: 12 }}>
        <input type="hidden" name="userId" value={item.userId} />
        <label className="input-field-group" style={{ marginBottom: 0 }}>
          <span className="input-field-label">{labels.newPassword}</span>
          <input name="password" type="password" required minLength={12} maxLength={200} autoComplete="new-password" className="input-filled" />
        </label>
        <button type="submit" className="btn btn-outlined btn-sm" disabled={pwPending}>
          {labels.setPassword}
        </button>
        <Result state={pwState} saved={labels.saved} />
      </form>
    </details>
  );
}

export function AddOrganisationForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(adminAddOrganisation, null);
  return (
    <form action={action} className="stack" style={{ gap: 10 }}>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.orgType}</span>
        <select name="type" defaultValue="contractor" className="input-filled">
          <option value="contractor">{labels.roleNames.contractor}</option>
          <option value="ngo">{labels.roleNames.ngo}</option>
        </select>
      </label>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.orgName}</span>
        <input name="name" required minLength={2} maxLength={120} className="input-filled" />
      </label>
      <label className="input-field-group" style={{ marginBottom: 0 }}>
        <span className="input-field-label">{labels.orgDetail}</span>
        <input name="detail" maxLength={200} className="input-filled" />
      </label>
      <button type="submit" className="btn btn-filled" disabled={pending}>
        {labels.add}
      </button>
      <Result state={state} saved={labels.saved} />
    </form>
  );
}

export function OrganisationToggle({ labels, type, id, active }: { labels: Labels; type: "contractor" | "ngo"; id: number; active: boolean }) {
  const [state, action, pending] = useActionState<AdminResult, FormData>(adminSetOrganisationActive, null);
  return (
    <form action={action}>
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" className="btn btn-outlined btn-sm" disabled={pending}>
        {active ? labels.deactivate : labels.activate}
      </button>
      {state && !state.ok && (
        <p className="label-small" role="alert" style={{ color: "var(--md-error)" }}>
          {state.error}
        </p>
      )}
    </form>
  );
}
