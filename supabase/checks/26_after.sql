-- =============================================================================
-- Migration 26: the check to run AFTER it. READ-ONLY (one SELECT; it changes nothing).
-- Paste all of it into the Supabase SQL Editor and press Run. You get one row per check.
-- Every row in the "ok" column must be true. If any is false, tell me before you use the Users page.
-- =============================================================================
with callable as (
  select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('my_account_state','admin_users_list','admin_users_export','admin_users_summary','admin_users_insights','admin_user_detail','admin_user_history','admin_user_notes','admin_user_note_add','admin_user_note_update','admin_user_note_delete','admin_user_suspend','admin_user_restore','admin_user_deactivate','admin_user_warn','admin_user_set_role','admin_set_role')
), helpers as (
  select p.oid, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and p.proname in ('role_rank','account_state','is_restricted','clean_text','may_act_on','restriction_rank','require_records_access','another_active_super_admin','write_audit','admin_users_rows','act_lock')
), tbl as (
  select unnest(array['user_account_status','user_account_actions','user_admin_notes']) as name
)
select * from (
  select 1 as n, 'the three tables exist' as "check",
         (select count(*) = 3 from tbl where to_regclass('public.' || name) is not null) as ok,
         '' as detail
  union all select 2, 'row level security is ON for all three',
         (select count(*) = 3 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relname in (select name from tbl) and c.relrowsecurity), ''
  union all select 3, 'no policy exists on them (so no browser can read or write them)',
         (select count(*) = 0 from pg_policies where schemaname = 'public' and tablename in (select name from tbl)), ''
  union all select 4, 'the signed-out and signed-in browser roles hold no right on the three tables',
         (select count(*) = 0 from tbl t, unnest(array['anon','authenticated']) r(role), unnest(array['select','insert','update','delete','truncate','references','trigger']) g(priv)
           where to_regclass('public.' || t.name) is not null and has_table_privilege(r.role, 'public.' || t.name, g.priv)), ''
  union all select 5, 'the history table''s counter is closed to the browser roles',
         (select count(*) = 0 from unnest(array['anon','authenticated']) r(role), unnest(array['usage','select','update']) g(priv)
           where to_regclass('public.user_account_actions_id_seq') is not null and has_sequence_privilege(r.role, 'public.user_account_actions_id_seq', g.priv)), ''
  union all select 6, 'all 17 public functions exist',
         (select count(*) = 17 from callable), (select count(*) from callable)::text || ' found'
  union all select 7, 'a signed-out visitor can run none of them',
         (select count(*) = 0 from callable where has_function_privilege('anon', oid, 'execute')), ''
  union all select 8, 'signed-in people can run all 17 (each one checks the caller''s role itself)',
         (select count(*) = 17 from callable where has_function_privilege('authenticated', oid, 'execute')), ''
  union all select 9, 'all 11 private helpers exist and neither browser role can run any',
         (select count(*) = 11 from helpers) and (select count(*) = 0 from helpers where has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute')), ''
  union all select 10, 'every one of those 28 functions fixes its search path',
         (select count(*) = 28 from (select oid from callable union all select oid from helpers) f join pg_proc p on p.oid = f.oid where p.proconfig @> array['search_path=""']), ''
  union all select 11, 'the three role checks are the new versions (they refuse a suspended or deactivated administrator)',
         (select count(*) = 3 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where p.prosrc like '%is_restricted%' and ((n.nspname = 'private' and p.proname in ('admin_require','is_admin')) or (n.nspname = 'public' and p.proname = 'admin_my_role'))), ''
  union all select 12, 'the new indexes exist',
         (select count(*) = 4 from pg_indexes where schemaname = 'public' and indexname in ('profiles_created_at_idx','user_account_status_status_idx','user_account_actions_user_idx','user_admin_notes_user_idx')), ''
  union all select 14, 'the audit entry function now refuses the account and role names (they come only from the functions that do the work)',
         (select count(*) = 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_log_action' and p.prosrc like '%reserved_action%'), ''
  union all select 13, 'a super admin still exists',
         (select count(*) >= 1 from public.admin_roles where role = 'super_admin'), ''
) t order by n;
