-- =============================================================================
-- Migration 26: the check to run BEFORE it. READ-ONLY (one SELECT; it changes nothing).
-- Paste all of it into the Supabase SQL Editor and press Run. You get one row per check.
-- Every row in the "ok" column must be true, EXCEPT the three marked (information), which only tell you what is there.
-- If any "ok" is false, do not run the migration: send me the table.
-- =============================================================================
select * from (
  select 1 as n, 'Stage 01 tables exist (admin_roles, admin_audit_log)' as "check",
         to_regclass('public.admin_roles') is not null and to_regclass('public.admin_audit_log') is not null as ok,
         'migration 24' as detail
  union all select 2, 'Stage 01 and 02 functions that migration 26 replaces or uses exist',
         to_regprocedure('private.admin_require(text[])') is not null
         and to_regprocedure('private.is_admin()') is not null
         and to_regprocedure('public.admin_my_role()') is not null
         and to_regprocedure('public.admin_set_role(uuid, text)') is not null
         and to_regprocedure('public.admin_log_action(text, text, text, jsonb)') is not null
         and to_regprocedure('private.admin_activity(timestamptz)') is not null
         and to_regprocedure('private.admin_window(text)') is not null,
         'migrations 24 and 25'
  union all select 3, 'the member tables it reads all exist',
         (select count(*) = 12 from unnest(array['profiles','user_presence','listening_sessions','listening_tracks','user_liked_tracks','friendships','user_follows','messages','rooms','room_members','playlists','admin_roles']) t(name)
           where to_regclass('public.' || t.name) is not null),
         'older migrations'
  union all select 4, 'the helper public.set_updated_at() exists', to_regprocedure('public.set_updated_at()') is not null, 'migration 1'
  union all select 5, 'the columns it reads exist (profiles and auth.users)',
         (select count(*) = 12 from information_schema.columns
           where (table_schema = 'public' and table_name = 'profiles' and column_name in ('id','username','display_name','avatar_path','bio','created_at','updated_at'))
              or (table_schema = 'auth' and table_name = 'users' and column_name in ('id','email','email_confirmed_at','last_sign_in_at','created_at'))),
         'profiles 7 + auth.users 5'
  union all select 6, 'the three browser roles exist (anon, authenticated, service_role)',
         (select count(*) = 3 from pg_roles where rolname in ('anon','authenticated','service_role')), 'Supabase built-ins'
  union all select 7, 'there is at least one super admin, so nobody can be locked out',
         (select count(*) >= 1 from public.admin_roles where role = 'super_admin'),
         (select count(*) from public.admin_roles where role = 'super_admin')::text || ' super admin(s)'
  union all select 8, 'none of the three new tables exists yet (a name clash would be skipped silently)',
         to_regclass('public.user_account_status') is null and to_regclass('public.user_account_actions') is null and to_regclass('public.user_admin_notes') is null,
         'if false, the migration was already run (that is safe, but tell me)'
  union all select 9, 'none of the new functions exists yet',
         (select count(*) = 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('my_account_state','admin_users_list','admin_users_export','admin_users_summary','admin_users_insights','admin_user_detail','admin_user_history','admin_user_notes','admin_user_note_add','admin_user_note_update','admin_user_note_delete','admin_user_suspend','admin_user_restore','admin_user_deactivate','admin_user_warn','admin_user_set_role')),
         'if false, the migration was already run'
  union all select 10, 'the index name it adds is free (or already on the right table)',
         not exists (select 1 from pg_indexes where indexname = 'profiles_created_at_idx' and tablename <> 'profiles'), 'profiles_created_at_idx'
  union all select 11, '(information) migrations 21 and 22 are NOT needed by migration 26',
         true,
         case when to_regclass('public.user_reports') is null then 'migration 21 (reports, data export, account deletion) is not on this database' else 'migration 21 is on this database' end
  union all select 12, '(information) every account is active at the start',
         true, 'no restriction can exist before migration 26'
  union all select 14, 'the five functions it re-creates have the same parameter names and answer types as the new versions (the migration would refuse to replace a function whose names or types differ)',
         coalesce((select proargnames = array['p_roles'] and prorettype = 'text'::regtype from pg_proc where oid = to_regprocedure('private.admin_require(text[])')), false)
         and coalesce((select proargnames is null and prorettype = 'boolean'::regtype from pg_proc where oid = to_regprocedure('private.is_admin()')), false)
         and coalesce((select proargnames is null and prorettype = 'text'::regtype from pg_proc where oid = to_regprocedure('public.admin_my_role()')), false)
         and coalesce((select proargnames = array['p_user','p_role'] and prorettype = 'void'::regtype from pg_proc where oid = to_regprocedure('public.admin_set_role(uuid, text)')), false)
         and coalesce((select proargnames = array['p_action','p_target_type','p_target_id','p_details'] and prorettype = 'void'::regtype from pg_proc where oid = to_regprocedure('public.admin_log_action(text, text, text, jsonb)')), false),
         'migrations 24 and 25'
  union all select 13, '(information) accounts that already have an Auth ban (migration 26 does not use bans)',
         true, (select count(*) from auth.users where banned_until is not null)::text || ' account(s) already banned'
) t order by n;
