begin;

-- One row per Claude call. Only the server writes here, so users cannot change counts a future cap relies on.
create table public.model_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.chat_conversations(id) on delete set null,
  purpose text not null check (purpose in ('chat', 'summary', 'report')),
  model text not null check (char_length(model) between 1 and 100),
  steps smallint not null check (steps between 0 and 100),
  uncached_input_tokens integer not null check (uncached_input_tokens >= 0),
  cache_read_tokens integer not null check (cache_read_tokens >= 0),
  cache_write_tokens integer not null check (cache_write_tokens >= 0),
  output_tokens integer not null check (output_tokens >= 0),
  created_at timestamptz not null default now()
);

create index model_usage_owner_recent
on public.model_usage (user_id, created_at desc);

alter table public.model_usage enable row level security;
revoke all on public.model_usage from public, anon, authenticated;
grant select, insert on public.model_usage to service_role;

commit;
