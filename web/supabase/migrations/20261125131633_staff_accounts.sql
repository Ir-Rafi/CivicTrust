-- Staff sign-in for the finals: officers, contractors and NGO/volunteer groups sign in with
-- Supabase Auth (email + password, accounts created by the city; no public sign-up). This table
-- links each auth user to its role and organisation. It is the only source of authorization:
-- JWT claims identify the user; the role is read from here on every request, so deactivating a
-- row takes effect at once. Citizens and the public need no account.

create table public.staff_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('officer', 'contractor', 'ngo')),
  display_name text not null check (length(trim(display_name)) between 2 and 80),
  contractor_id bigint references public.contractors (id) on delete restrict,
  ngo_id bigint references public.ngos (id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  -- A contractor account belongs to exactly one contractor, an NGO account to exactly one NGO,
  -- and an officer account to neither.
  constraint staff_accounts_org_matches_role check (
    (role = 'officer' and contractor_id is null and ngo_id is null)
    or (role = 'contractor' and contractor_id is not null and ngo_id is null)
    or (role = 'ngo' and ngo_id is not null and contractor_id is null)
  )
);

create index staff_accounts_contractor_id_idx on public.staff_accounts (contractor_id);
create index staff_accounts_ngo_id_idx on public.staff_accounts (ngo_id);

-- Server-only, like every other table: RLS on with no policies, and no grants to the API roles.
alter table public.staff_accounts enable row level security;
revoke all on public.staff_accounts from anon, authenticated;

comment on table public.staff_accounts is
  'Role and organisation of each staff sign-in (officer, contractor, NGO). Read by the server with the secret key; never exposed to the Data API.';
