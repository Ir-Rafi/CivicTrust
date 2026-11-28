// Access model. Citizen and public screens need no account: a role cookie switches between them.
// Officer, contractor and NGO roles come only from a signed-in staff account (Supabase Auth +
// staff_accounts; see src/lib/auth), so this cookie can never grant them.

export const ROLE_COOKIE = "ct_role";
export const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export const ROLES =["citizen", "officer", "contractor", "ngo", "public"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export const ROLE_HOME: Record<Role, string> = {
  citizen: "/citizen",
  officer: "/officer",
  contractor: "/contractor",
  ngo: "/ngo",
  public: "/public",
};
