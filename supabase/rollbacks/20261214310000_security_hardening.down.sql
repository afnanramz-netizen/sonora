-- =============================================================================
-- ROLLBACK of SONORA migration 19 (security hardening, Phase 11A)
-- =============================================================================
-- NOT a migration: it lives outside supabase/migrations on purpose, so nothing ever runs it
-- by itself. You run it by hand in the Supabase SQL Editor, only if migration 19 has to be undone.
--
-- What it does, in this order (so that no policy is ever left pointing at something missing):
--   1. gives signed-in people their old right to call the ten helper functions again;
--   2. points every policy back at the public helpers instead of the private copies;
--   3. removes the private copies, and the private schema if nothing else lives in it;
--   4. removes api_take().
--
-- What it does NOT touch: any table or row. (Counters that api_take() wrote into chat_budget are
-- left; they are small and expire by themselves.)
--
-- IMPORTANT: undoing migration 19 re-opens finding M2 of the Phase 11 audit (any signed-in person
-- can ask whether another person is in a room they know the id of) and puts the in-memory rate limits
-- back in charge ONLY if you also redeploy the code from before Phase 11A, because the new code calls
-- api_take() and fails open without it (it keeps working, with the per-server limits only).
--
-- Safe to run twice. Rehearsed in the test database (tests/db/rollback-rehearsal.test.ts): after it,
-- every policy and every right on the ten helpers is the same as before migration 19.
-- =============================================================================

-- 1. The old rights (migrations 2, 7 and 11 gave execute to signed-in people and the service role).
grant execute on function public.is_room_member(uuid, uuid) to authenticated;
grant execute on function public.is_room_manager(uuid, uuid) to authenticated;
grant execute on function public.room_role(uuid, uuid) to authenticated;
grant execute on function public.is_conversation_participant(uuid, uuid) to authenticated;
grant execute on function public.can_invite_to_room(uuid, uuid) to authenticated;
grant execute on function public.is_room_host_text(text, uuid) to authenticated;
grant execute on function public.can_read_chat_object(text, uuid) to authenticated;
grant execute on function public.can_remove_chat_object(text, uuid) to authenticated;
grant execute on function public.can_upload_chat_object(text, uuid) to authenticated;
grant execute on function public.chat_object_in_scope(text, uuid) to authenticated;

-- 2. Policies back to the public helpers (the same rewrite as migration 19, the other way round).
do $policies$
declare
  pol record;
  helper text;
  new_using text;
  new_check text;
  helpers text[] := array[
    'is_room_member', 'is_room_manager', 'room_role', 'is_conversation_participant',
    'can_invite_to_room', 'is_room_host_text',
    'can_read_chat_object', 'can_remove_chat_object', 'can_upload_chat_object', 'chat_object_in_scope'
  ];
begin
  for pol in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname in ('public', 'storage', 'realtime')
  loop
    new_using := pol.qual;
    new_check := pol.with_check;
    foreach helper in array helpers loop
      new_using := regexp_replace(new_using, 'private\.' || helper || '\(', 'public.' || helper || '(', 'g');
      new_check := regexp_replace(new_check, 'private\.' || helper || '\(', 'public.' || helper || '(', 'g');
    end loop;
    if new_using is distinct from pol.qual or new_check is distinct from pol.with_check then
      execute format(
        'alter policy %I on %I.%I %s %s',
        pol.policyname, pol.schemaname, pol.tablename,
        case when new_using is distinct from pol.qual then format('using (%s)', new_using) else '' end,
        case when new_check is distinct from pol.with_check then format('with check (%s)', new_check) else '' end
      );
    end if;
  end loop;
end
$policies$;

-- 3. The private copies (only the ten migration 19 made), then the schema if it is now empty.
do $private$
declare
  fn record;
begin
  for fn in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'private'
       and p.proname in ('is_room_member', 'is_room_manager', 'room_role', 'is_conversation_participant',
                         'can_invite_to_room', 'is_room_host_text',
                         'can_read_chat_object', 'can_remove_chat_object', 'can_upload_chat_object', 'chat_object_in_scope')
  loop
    execute format('drop function private.%I(%s)', fn.proname, fn.args);
  end loop;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private')
     and not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private') then
    drop schema if exists private;
  end if;
end
$private$;

-- 4. The shared limiter.
drop function if exists public.api_take(text);
