begin;

-- Chats now continue past 40 messages: the model sees a rolling summary plus the most recent messages.
-- The whole transcript is still rewritten on every streaming checkpoint, which bounds how large it may grow.
create or replace function public.valid_chat_messages(messages jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(messages) = 'array' then
    jsonb_array_length(messages) <= 200
    and octet_length(messages::text) <= 1048576
    and not exists (
      select 1 from jsonb_array_elements(messages) as entry
      where jsonb_typeof(entry) is distinct from 'object'
        or jsonb_typeof(entry->'id') is distinct from 'string'
        or length(entry->>'id') not between 1 and 128
        or entry->>'role' is null
        or entry->>'role' not in ('user', 'assistant')
        or jsonb_typeof(entry->'content') is distinct from 'string'
        or entry - array['id', 'role', 'content'] <> '{}'::jsonb
    )
  else false end;
$$;

alter table public.chat_conversations
  add column summary text not null default '' check (length(summary) <= 4000),
  add column summary_through text check (summary_through is null or length(summary_through) between 1 and 128);

commit;
