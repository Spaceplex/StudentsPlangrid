create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  umbc_id text not null unique,
  name text not null,
  email text not null unique,
  password_hash text not null,
  role text not null default 'contractor' check (role in ('admin', 'contractor')),
  created_at timestamptz not null default now()
);

create index if not exists users_role_idx on public.users(role);
