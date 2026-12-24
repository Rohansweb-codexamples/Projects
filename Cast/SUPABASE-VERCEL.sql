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


-- Persistent Guess the Song catalogue and audio storage
create table if not exists public.cast_christmas_songs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  options jsonb not null,
  correct_index integer not null check (correct_index between 0 and 3),
  file_path text not null,
  public_url text not null,
  uploaded_at timestamptz not null default now()
);

alter table public.cast_christmas_songs enable row level security;

drop policy if exists "Cast songs are readable" on public.cast_christmas_songs;
create policy "Cast songs are readable"
on public.cast_christmas_songs for select to anon, authenticated using (true);

drop policy if exists "Cast songs can be added" on public.cast_christmas_songs;
create policy "Cast songs can be added"
on public.cast_christmas_songs for insert to anon, authenticated with check (
  jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cast-audio', 'cast-audio', true, 104857600,
  array['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/aac','audio/flac','audio/x-m4a','application/octet-stream'])
on conflict (id) do update set public = true;

drop policy if exists "Cast audio can be uploaded" on storage.objects;
create policy "Cast audio can be uploaded"
on storage.objects for insert to anon, authenticated
with check (bucket_id = 'cast-audio');

drop policy if exists "Cast audio can be listed" on storage.objects;
create policy "Cast audio can be listed"
on storage.objects for select to anon, authenticated
using (bucket_id = 'cast-audio');
