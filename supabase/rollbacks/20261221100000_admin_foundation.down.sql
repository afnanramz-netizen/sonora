-- Undoes migration 24: the Control Room's tables and functions are removed.
-- This DELETES the list of administrators and the audit log. Export them first
-- if they must be kept. Nothing else in the database is touched.

drop function if exists public.admin_moderation_overview(integer);
drop function if exists public.admin_popular_tracks(integer, integer);
drop function if exists public.admin_recent_registrations(integer);
drop function if exists public.admin_live_rooms(integer);
drop function if exists public.admin_platform_activity(integer);
drop function if exists public.admin_dashboard_metrics();
drop function if exists private.admin_live_now();
drop function if exists public.admin_audit_recent(integer);
drop function if exists public.admin_log_action(text, text, text, jsonb);
drop function if exists public.admin_set_role(uuid, text);
drop function if exists public.admin_my_role();
drop function if exists private.admin_require(text[]);
drop table if exists public.admin_audit_log;
drop table if exists public.admin_roles;
