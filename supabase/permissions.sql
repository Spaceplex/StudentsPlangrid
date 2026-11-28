begin;

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  is_admin boolean not null default false
);

create table if not exists public.app_sessions (
  token_hash text primary key,
  user_id uuid not null references public.app_users(id) on delete cascade,
  expires_at timestamptz not null
);

create table if not exists public.building_memberships (
  user_id uuid not null references public.app_users(id) on delete cascade,
  building_id uuid not null references public.buildings(id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  primary key (building_id, user_id)
);

create index if not exists building_memberships_user_idx on public.building_memberships(user_id);

alter table public.app_users enable row level security;
alter table public.app_sessions enable row level security;
alter table public.building_memberships enable row level security;
alter table public.buildings enable row level security;
alter table public.sheets enable row level security;
alter table public.tasks enable row level security;
alter table public.attachments enable row level security;

revoke all on public.app_users, public.app_sessions, public.building_memberships,
  public.buildings, public.sheets, public.tasks, public.attachments from public, anon, authenticated;
grant select, insert, update, delete on public.app_users, public.app_sessions, public.building_memberships,
  public.buildings, public.sheets, public.tasks, public.attachments to service_role;

-- Existing files keep their keys when the buckets become private.
update storage.buckets set public = false where id in ('floor-plans', 'task-media');

-- Keep any existing Storage policies for other buckets in place.
drop policy if exists plangrid_private_files on storage.objects;
create policy plangrid_private_files on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id not in ('floor-plans', 'task-media'))
  with check (bucket_id not in ('floor-plans', 'task-media'));

commit;
