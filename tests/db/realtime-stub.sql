-- A MINIMAL stand-in for the parts of Supabase Realtime that migration 2 touches,
-- so it can run in a plain local Postgres (PGlite). It is NOT Realtime:
--   * realtime.messages   the table whose policies decide who may receive messages
--   * realtime.topic()    the topic of the channel being joined (set by the test)
--   * realtime.broadcast_changes()  records what would have been sent, in realtime.sent
create schema realtime;

create table realtime.messages (
  id bigserial primary key,
  topic text not null,
  extension text not null
);
alter table realtime.messages enable row level security;

create table realtime.sent (
  id bigserial primary key,
  topic text,
  event text,
  operation text,
  table_name text,
  new_row jsonb,
  old_row jsonb
);

create function realtime.topic() returns text
language sql stable
as $$ select nullif(current_setting('realtime.topic', true), '') $$;

create function realtime.broadcast_changes(
  topic_name text,
  event_name text,
  operation text,
  table_name text,
  table_schema text,
  new record,
  old record,
  level text default 'ROW'
) returns void
language plpgsql
security definer
as $$
begin
  insert into realtime.sent (topic, event, operation, table_name, new_row, old_row)
  values (
    topic_name,
    event_name,
    operation,
    table_name,
    case when new is null then null else to_jsonb(new) end,
    case when old is null then null else to_jsonb(old) end
  );
end
$$;

grant usage on schema realtime to anon, authenticated, service_role;
grant select, insert on realtime.messages to authenticated;
grant usage on all sequences in schema realtime to authenticated;
grant execute on function realtime.topic() to authenticated, service_role;
