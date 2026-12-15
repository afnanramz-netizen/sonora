-- =============================================================================
-- SONORA migration 19: security hardening (Phase 11A)
-- =============================================================================
-- Two things, both found by the Phase 11 audit (docs/PHASE11_AUDIT_AND_PLAN.md):
--
-- 1. M2: ten helper functions that Row Level Security needs could be called
--    straight from a browser by ANY signed-in person, with ANY ids, so a person
--    could ask "is this user in that room, and as what?" about someone else. The
--    room or conversation id has to be known (they are not guessable), so the
--    reach was small, but there is no reason to leave the question open.
--    The fix is the standard one: the policies now call copies that live in a
--    schema the web API does not expose (private), and the public versions are
--    closed to browsers. Other database functions keep calling the public ones
--    (they run with their owner's rights, so they do not need browser rights).
--
-- 2. H4: the "slow down" limits on searches, library reads and writes, GIFs,
--    voice server lookups and friend requests were counted in each web server's
--    own memory, which barely limits anything on a host that runs many copies.
--    api_take() counts them in the database, per person, the same way the chat
--    limits already work. Unknown limit names are refused, so nobody can use it
--    to fill the table with made-up names.
--
-- Run it after migrations 1 to 18. Safe to run twice. It changes no table, no
-- row and no stored data.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. The private schema and the copies the policies will use
-- -----------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
-- A policy's function calls are looked up when the policy is written, so running
-- the policy needs only the function's own execute right (tested: it works without
-- this line too). The grant is kept as belt and braces for Supabase's own services.
-- The web API does not expose this schema, so nobody can call these from a browser
-- by name; the "Exposed schemas" setting must keep it that way (docs/PHASE11A_SECURITY.md).
grant usage on schema private to authenticated, service_role;

do $helpers$
declare
  helper text;
  fn record;
begin
  foreach helper in array array[
    'is_room_member', 'is_room_manager', 'room_role', 'is_conversation_participant',
    'can_invite_to_room', 'is_room_host_text',
    'can_read_chat_object', 'can_remove_chat_object', 'can_upload_chat_object', 'chat_object_in_scope'
  ] loop
    for fn in
      select pg_get_function_identity_arguments(p.oid) as args,
             pg_get_function_result(p.oid) as result,
             (select string_agg('$' || i, ', ' order by i) from generate_series(1, p.pronargs::integer) as i) as forward,
             (select string_agg(format_type(t, null), ', ') from unnest(p.proargtypes::oid[]) as t) as types
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = helper
    loop
      execute format(
        'create or replace function private.%I(%s) returns %s language sql stable security definer set search_path = '''' as $body$ select public.%I(%s) $body$',
        helper, fn.args, fn.result, helper, fn.forward
      );
      execute format('revoke all on function private.%I(%s) from public, anon', helper, fn.types);
      execute format('grant execute on function private.%I(%s) to authenticated, service_role', helper, fn.types);
    end loop;
  end loop;
end
$helpers$;


-- -----------------------------------------------------------------------------
-- 2. Point every policy at the copies
-- -----------------------------------------------------------------------------
-- Rewrites the text of each policy that calls one of the helpers (in the public,
-- storage and realtime schemas) and nothing else. Running it again changes
-- nothing: a call that already says private. is skipped.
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
      new_using := regexp_replace(new_using, '(^|[^A-Za-z0-9_.])(public\.)?' || helper || '\(', '\1private.' || helper || '(', 'g');
      new_check := regexp_replace(new_check, '(^|[^A-Za-z0-9_.])(public\.)?' || helper || '\(', '\1private.' || helper || '(', 'g');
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


-- -----------------------------------------------------------------------------
-- 3. Close the public versions to browsers
-- -----------------------------------------------------------------------------
-- (Database functions that call them run as their owner, who keeps the right.)
revoke all on function public.is_room_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_room_manager(uuid, uuid) from public, anon, authenticated;
revoke all on function public.room_role(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_conversation_participant(uuid, uuid) from public, anon, authenticated;
revoke all on function public.can_invite_to_room(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_room_host_text(text, uuid) from public, anon, authenticated;
revoke all on function public.can_read_chat_object(text, uuid) from public, anon, authenticated;
revoke all on function public.can_remove_chat_object(text, uuid) from public, anon, authenticated;
revoke all on function public.can_upload_chat_object(text, uuid) from public, anon, authenticated;
revoke all on function public.chat_object_in_scope(text, uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 4. One shared limiter for the web server's own routes
-- -----------------------------------------------------------------------------
-- Counts per person in public.chat_budget (the table the chat limits use), under
-- a name of its own ("api_..."), so it never shares a budget with a chat limit.
-- Over the limit it raises the same "rate_limited" (54000) as every other limit.
create or replace function public.api_take(p_bucket text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  max_calls integer;
  window_seconds integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select b.max_calls, b.window_seconds into max_calls, window_seconds
    from (values
      ('music_search', 40, 60),
      ('library_read', 120, 60),
      ('member_action', 120, 60),
      ('gif_search', 30, 60),
      ('voice_ice', 30, 60),
      ('friend_request', 10, 60)
    ) as b(name, max_calls, window_seconds)
   where b.name = p_bucket;
  if not found then
    raise exception 'invalid_bucket' using errcode = '22023';
  end if;
  perform public.chat_take('api_' || p_bucket, max_calls, window_seconds);
end;
$$;

revoke all on function public.api_take(text) from public, anon;
grant execute on function public.api_take(text) to authenticated;
