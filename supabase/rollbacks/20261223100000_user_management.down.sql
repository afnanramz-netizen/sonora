-- Undoes migration 26: user management.
-- WARNING: this deletes the three new tables and so every suspension, warning, note and history row in them.
-- Make an export first if any of that matters. Nothing about members' own data is touched.
-- The Stage 01/02 functions it re-created are put back as they were (they stop looking at suspensions, and
-- admin_log_action accepts any action name again).

drop function if exists public.admin_user_set_role(uuid, text, text);
drop function if exists public.admin_user_warn(uuid, text, text);
drop function if exists public.admin_user_deactivate(uuid, text);
drop function if exists public.admin_user_restore(uuid, text);
drop function if exists public.admin_user_suspend(uuid, text, integer);
drop function if exists private.act_lock();
drop function if exists public.admin_user_note_delete(uuid);
drop function if exists public.admin_user_note_update(uuid, text);
drop function if exists public.admin_user_note_add(uuid, text);
drop function if exists public.admin_user_notes(uuid);
drop function if exists public.admin_user_history(uuid, integer);
drop function if exists public.admin_user_detail(uuid);
drop function if exists public.admin_users_insights(text);
drop function if exists public.admin_users_summary();
drop function if exists public.admin_users_export(text, text, text, text, date, date, text, text);
drop function if exists public.admin_users_list(text, text, text, text, date, date, text, text, integer, integer);
drop function if exists private.admin_users_rows(boolean, text, text, text, text, date, date, text, text);
drop function if exists public.my_account_state();

-- Stage 01's role function as it was (super administrators only, never your own).
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin']);
  caller uuid := (select auth.uid());
  before text;
begin
  if p_user is null or p_user = caller then
    raise exception 'own_role' using errcode = '42501';
  end if;
  select a.role into before from public.admin_roles a where a.user_id = p_user;
  if p_role is null then
    delete from public.admin_roles a where a.user_id = p_user;
  else
    insert into public.admin_roles (user_id, role) values (p_user, p_role)
    on conflict (user_id) do update set role = excluded.role, updated_at = now();
  end if;
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values (caller, mine, 'admin.role_changed', 'user', p_user::text, jsonb_build_object('from', before, 'to', p_role));
end;
$$;

create or replace function private.admin_require(p_roles text[])
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  mine text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select a.role into mine from public.admin_roles a where a.user_id = caller;
  if mine is null or not (mine = any (p_roles)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return mine;
end;
$$;

create or replace function public.admin_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select a.role from public.admin_roles a where a.user_id = (select auth.uid()) $$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.admin_roles a where a.user_id = (select auth.uid())) $$;

-- Stage 01's audit entry function as it was.
create or replace function public.admin_log_action(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);
begin
  -- A log must never become a place where secrets collect.
  if coalesce(p_details, '{}'::jsonb)::text ~* '"[^"]*(password|passwd|token|secret|cookie|authorization|api_?key|service_role)[^"]*"\s*:' then
    raise exception 'secret_in_audit' using errcode = '22023';
  end if;
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values ((select auth.uid()), mine, p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

drop function if exists private.write_audit(uuid, text, text, uuid, jsonb);
drop function if exists private.another_active_super_admin(uuid);
drop function if exists private.restriction_rank(uuid);
drop function if exists private.require_records_access(uuid, text, uuid);
drop function if exists private.may_act_on(uuid, text, uuid);
drop function if exists private.clean_text(text, integer, integer, boolean);
drop function if exists private.is_restricted(uuid);
drop function if exists private.account_state(uuid);
drop function if exists private.role_rank(text);

drop index if exists public.profiles_created_at_idx;

drop table if exists public.user_admin_notes;
drop table if exists public.user_account_actions;
drop table if exists public.user_account_status;
