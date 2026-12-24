-- Cast Vercel + Supabase Realtime setup
-- Run in Supabase Dashboard > SQL Editor.
-- Temporary public test policies: lock these down before public use.

create table if not exists public.cast_state (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.cast_events (
  id bigint generated always as identity primary key,
  event_name text not null,
  payload jsonb not null default '{}'::jsonb,
  sender_id text,
  sender_role text,
  created_at timestamptz not null default now()
);

alter table public.cast_events add column if not exists sender_id text;
alter table public.cast_events add column if not exists sender_role text;

alter table public.cast_state enable row level security;
alter table public.cast_events enable row level security;

drop policy if exists "Cast read state" on public.cast_state;
create policy "Cast read state" on public.cast_state for select to anon, authenticated using (true);
drop policy if exists "Cast insert state" on public.cast_state;
create policy "Cast insert state" on public.cast_state for insert to anon, authenticated with check (true);
drop policy if exists "Cast update state" on public.cast_state;
create policy "Cast update state" on public.cast_state for update to anon, authenticated using (true) with check (true);

drop policy if exists "Cast read events" on public.cast_events;
create policy "Cast read events" on public.cast_events for select to anon, authenticated using (true);
drop policy if exists "Cast insert events" on public.cast_events;
create policy "Cast insert events" on public.cast_events for insert to anon, authenticated with check (true);

insert into public.cast_state(id, state) values ('main', '{}'::jsonb)
on conflict (id) do nothing;

create index if not exists cast_events_created_at_idx on public.cast_events(created_at desc);

do $$
begin
  alter publication supabase_realtime add table public.cast_events;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.cast_state;
exception when duplicate_object then null;
end $$;
