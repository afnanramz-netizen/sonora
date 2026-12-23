-- A MINIMAL stand-in for the parts of Supabase that migration 1 depends on, so
-- the migration can run in a plain local Postgres (PGlite). It is NOT Supabase:
-- it only provides the roles, auth.users, auth.uid(), and storage tables /
-- helper used by supabase/migrations/20261212190000_profiles_and_avatars.sql.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email varchar(255),
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  -- Real Supabase has both; the account export and the account deletion safeguard read them.
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz,
  -- Real Supabase has this too; a normal account has confirmed its email.
  email_confirmed_at timestamptz default now(),
  -- Supabase Auth's own account ban: null, or the moment the ban ends (docs/ACCOUNT_BAN_INTEGRATION_PLAN.md).
  banned_until timestamptz
);
-- Supabase's auth.uid() reads the signed-in user's id from the request's login token.
create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner_id text,
  created_at timestamptz default now(),
  -- Real Storage records the object's size and type here ({"size": 1234, "mimetype": "image/png"}).
  metadata jsonb
);
alter table storage.objects enable row level security;
-- storage.foldername('a/b/c.png') = {a,b}
create function storage.foldername(name text) returns text[]
language plpgsql
as $$
declare parts text[];
begin
  parts := string_to_array(name, '/');
  return parts[1:array_length(parts, 1) - 1];
end
$$;

grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
-- Supabase gives these roles broad table grants on storage.objects and relies on
-- Row Level Security to restrict them; the stub does the same.
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;

-- Supabase gives anon, authenticated and service_role EXECUTE on every new function in "public" by default.
-- The stand-in does the same, so a migration that forgets to take a function away from browsers is caught
-- by the tests (it would be callable on the live project).
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
