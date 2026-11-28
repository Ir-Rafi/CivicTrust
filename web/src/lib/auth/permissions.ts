// Who may do what, as plain functions so the rules are unit-tested and every server action
// uses the same ones. Identity comes from Supabase Auth; the role and organisation come from the
// staff_accounts table (never from the browser, never from user-editable JWT metadata).

import { ROLE_HOME, type Role } from "@/lib/roles";

export const STAFF_ROLES = ["officer", "contractor", "ngo", "admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/** Where each staff account lands after signing in. */
export const STAFF_HOME: Record<StaffRole, string> = {
  officer: ROLE_HOME.officer,
  contractor: ROLE_HOME.contractor,
  ngo: ROLE_HOME.ngo,
  admin: "/admin",
};

/** Staff roles that are also screens in the role switcher (admin has its own screen). */
type WorkRole = Exclude<StaffRole, "admin">;
function isWorkRole(role: StaffRole): role is WorkRole {
  return role !== "admin";
}

/** Any signed-in user (citizen or staff). The name is for display only, never for authorization. */
export type UserAccount = {
  userId: string;
  email: string | null;
  name: string;
};

/** A signed-in, active staff account. contractorId/ngoId are set only for that role. */
export type StaffAccount = {
  userId: string;
  role: StaffRole;
  name: string;
  contractorId: number | null;
  ngoId: number | null;
};

/** The row shape read from staff_accounts. */
export type StaffRow = {
  user_id: string;
  role: string;
  display_name: string;
  contractor_id: number | null;
  ngo_id: number | null;
  active: boolean;
  /** The linked organisation's state, when read together with the account. */
  contractor?: { active: boolean } | null;
  ngo?: { active: boolean } | null;
};

/** A usable account from a staff_accounts row, or null when it is inactive or inconsistent. */
export function staffFromRow(row: StaffRow | null | undefined): StaffAccount | null {
  if (!row || !row.active || !isStaffRole(row.role)) return null;
  const contractorId = row.role === "contractor" ? row.contractor_id : null;
  const ngoId = row.role === "ngo" ? row.ngo_id : null;
  if (row.role === "contractor" && (!contractorId || row.contractor?.active === false)) return null;
  if (row.role === "ngo" && (!ngoId || row.ngo?.active === false)) return null;
  return { userId: row.user_id, role: row.role, name: row.display_name.trim(), contractorId, ngoId };
}

/**
 * The role a request acts as. Citizen and public screens stay open to everyone (no account), so a
 * citizen/public cookie wins, even for signed-in staff browsing the portal. A staff role is granted
 * only by a signed-in account with that role; a role cookie alone never grants one.
 */
export function effectiveRole(cookieRole: Role | null, staff: StaffAccount | null): Role | null {
  if (cookieRole === "citizen" || cookieRole === "public") return cookieRole;
  return staff && isWorkRole(staff.role) ? staff.role : null;
}

/** The work-order owner a crew account acts for. */
export function assigneeOf(staff: StaffAccount): { contractorId: number } | { ngoId: number } | null {
  if (staff.role === "contractor" && staff.contractorId) return { contractorId: staff.contractorId };
  if (staff.role === "ngo" && staff.ngoId) return { ngoId: staff.ngoId };
  return null;
}

/** A contractor may submit repairs only for its own work orders, an NGO only for its own. */
export function canSubmitRepairFor(
  staff: StaffAccount | null,
  order: { assignee_type: string; contractor_id: number | null; ngo_id: number | null },
): boolean {
  if (!staff) return false;
  if (staff.role === "contractor") return order.assignee_type === "contractor" && order.contractor_id === staff.contractorId;
  if (staff.role === "ngo") return order.assignee_type === "ngo" && order.ngo_id === staff.ngoId;
  return false;
}

/** Admins manage staff accounts and organisations; they do not work cases. */
export function isAdmin(staff: StaffAccount | null): staff is StaffAccount & { role: "admin" } {
  return staff?.role === "admin";
}

/** Officers decide: corrections, assignments, repair reviews, payment release, the assistant. */
export function isOfficer(staff: StaffAccount | null): staff is StaffAccount & { role: "officer" } {
  return staff?.role === "officer";
}
