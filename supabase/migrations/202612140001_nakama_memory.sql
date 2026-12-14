begin;

alter table public.profiles
  add column coach_tone text not null default 'warm' check (coach_tone in ('warm', 'direct', 'hype')),
  add column about_me text not null default '' check (char_length(about_me) <= 500),
  add column memory_enabled boolean not null default false;

create table public.user_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('goal', 'injury', 'preference', 'schedule', 'other')),
  content text not null check (char_length(content) between 1 and 280 and content = btrim(content)),
  source_conversation_id uuid references public.chat_conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index user_memories_owner_recent
on public.user_memories (user_id, created_at desc);

alter table public.user_memories enable row level security;
revoke all on public.user_memories from public, anon, authenticated;
grant select, insert, update, delete on public.user_memories to authenticated;

create policy "Invited users read their own memories"
on public.user_memories for select to authenticated
using ((select auth.uid()) = user_id and (select public.has_beta_access()));

-- Saving requires memory to be on at write time, so a chat turn cannot save after the user turns it off.
create policy "Invited users create their own memories while memory is on"
on public.user_memories for insert to authenticated
with check (
  (select auth.uid()) = user_id and (select public.has_beta_access())
  and exists (select 1 from public.profiles where profiles.user_id = (select auth.uid()) and profiles.memory_enabled)
);

create policy "Invited users update their own memories"
on public.user_memories for update to authenticated
using ((select auth.uid()) = user_id and (select public.has_beta_access()))
with check ((select auth.uid()) = user_id and (select public.has_beta_access()));

create policy "Invited users delete their own memories"
on public.user_memories for delete to authenticated
using ((select auth.uid()) = user_id and (select public.has_beta_access()));

create trigger user_memories_updated_at
before update on public.user_memories
for each row execute function public.touch_profile_updated_at();

create function public.limit_user_memories()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('user_memories:' || new.user_id::text));
  if (select count(*) from public.user_memories where user_id = new.user_id) >= 100 then
    raise exception 'memory limit reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_user_memories() from public, anon, authenticated;

create trigger user_memories_limit
before insert on public.user_memories
for each row execute function public.limit_user_memories();

commit;
