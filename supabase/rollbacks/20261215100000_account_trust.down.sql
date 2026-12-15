-- =============================================================================
-- ROLLBACK of SONORA migration 21 (account trust, Phase 12B)
-- =============================================================================
-- NOT a migration: it lives outside supabase/migrations on purpose, so nothing ever runs it
-- by itself. You run it by hand in the Supabase SQL Editor, only if migration 21 has to be undone.
--
-- What it does: removes the five functions migration 21 added (report_user, report_message,
-- export_my_data, my_storage_objects, delete_my_account) and the two tables (user_reports,
-- message_reports) with their indexes.
--
-- !! It DELETES every report about a person or a message that has been filed. Export them first
-- (docs/MODERATION.md has the query) if you want to keep them. It does NOT touch anything else:
-- no account, profile, message, room or file is changed, and reports about ROOMS (migration 17)
-- are not affected.
--
-- !! If any account was deleted with delete_my_account, that deletion is permanent and this script
-- cannot bring it back (nothing can, except a backup).
--
-- After it, the app still builds, but "Delete account", "Download my data" and "Report" for people
-- and messages answer "not available yet" (the app already handles a missing function that way).
--
-- Safe to run twice. Rehearsed in the test database (tests/db/rollback-rehearsal.test.ts): after
-- it, every function, index, policy and right is exactly as it was before migration 21.
-- =============================================================================

drop function if exists public.delete_my_account(text);
drop function if exists public.my_storage_objects(integer, integer);
drop function if exists public.export_my_data();
drop function if exists public.report_message(uuid, text, text);
drop function if exists public.report_user(uuid, text, text);

drop table if exists public.message_reports;
drop table if exists public.user_reports;
