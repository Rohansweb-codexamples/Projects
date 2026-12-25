-- CAST: complete Supabase database setup
-- Run this entire file once in Supabase Dashboard > SQL Editor > New query.
-- Project: cmjgqrvxpctzoxrfawpq
--
-- This creates persistent tables for Cast settings/state, realtime events,
-- Guess the Song questions, the wider music library, favourites/categories,
-- Bingo games/players/calls/claims, and public Storage buckets.
--
-- IMPORTANT:
-- The current Vercel pages still need their JavaScript migrated to read/write
-- these tables. SQL alone cannot replace the old Socket.IO server.js.
-- Policies below are permissive for a private family test. Do not use this
-- configuration for a public production app without adding authentication
-- and role checks.

create extension if not exists pgcrypto;

-- 1. Shared Cast state: TV settings, Christmas settings, game state, etc.
create table if not exists public.cast_state (
  id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Realtime event stream used for live controller/viewer updates.
create table if not exists public.cast_events (
  id bigint generated always as identity primary key,
  event_name text not null,
  payload jsonb not null default '{}'::jsonb,
  sender_id text,
  sender_role text,
  created_at timestamptz not null default now()
);
create index if not exists cast_events_created_at_idx
  on public.cast_events(created_at desc);
create index if not exists cast_events_name_created_idx
  on public.cast_events(event_name, created_at desc);

-- 3. Guess the Song: preserve question details independently of audio files.
create table if not exists public.cast_christmas_songs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text,
  options jsonb not null default '[]'::jsonb,
  correct_index integer not null default 0 check (correct_index between 0 and 3),
  category text not null default 'Christmas',
  audio_path text,
  file_path text,
  public_url text,
  filename text,
  artwork_url text,
  sort_order integer not null default 0,
  is_favourite boolean not null default false,
  active boolean not null default true,
  extra jsonb not null default '{}'::jsonb,
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cast_christmas_songs_four_options
    check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4)
);
create index if not exists cast_christmas_songs_order_idx
  on public.cast_christmas_songs(sort_order, title);
create index if not exists cast_christmas_songs_category_idx
  on public.cast_christmas_songs(category);

-- Compatibility columns for the earlier Cast SQL version.
alter table public.cast_christmas_songs add column if not exists artist text;
alter table public.cast_christmas_songs add column if not exists category text not null default 'Christmas';
alter table public.cast_christmas_songs add column if not exists audio_path text;
alter table public.cast_christmas_songs add column if not exists sort_order integer not null default 0;
alter table public.cast_christmas_songs add column if not exists is_favourite boolean not null default false;
alter table public.cast_christmas_songs add column if not exists active boolean not null default true;
alter table public.cast_christmas_songs add column if not exists extra jsonb not null default '{}'::jsonb;
alter table public.cast_christmas_songs add column if not exists updated_at timestamptz not null default now();

-- 4. General music library used by soundtracks, loops, effects and uploaded tracks.
create table if not exists public.cast_music_tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text,
  category text not null default 'other',
  custom_category text,
  audio_path text,
  public_url text,
  filename text,
  duration_seconds numeric,
  is_favourite boolean not null default false,
  sort_order integer not null default 0,
  source text not null default 'Uploaded',
  extra jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cast_music_tracks_category_idx
  on public.cast_music_tracks(category, sort_order, title);

create table if not exists public.cast_music_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 5. Persistent Guess the Song session and player scores.
create table if not exists public.cast_music_sessions (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique,
  active boolean not null default true,
  current_song_id uuid references public.cast_christmas_songs(id) on delete set null,
  question_started_at timestamptz,
  question_duration_seconds integer not null default 20,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cast_music_sessions_active_idx
  on public.cast_music_sessions(active, updated_at desc);

create table if not exists public.cast_music_players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.cast_music_sessions(id) on delete cascade,
  player_key text not null,
  display_name text not null,
  score integer not null default 0,
  answered boolean not null default false,
  last_answer_correct boolean,
  joined_at timestamptz not null default now(),
  unique(session_id, player_key)
);

-- 6. Bingo persistent game, player cards, calls and claims.
create table if not exists public.cast_bingo_games (
  id uuid primary key default gen_random_uuid(),
  game_code text not null unique,
  active boolean not null default true,
  round_number integer not null default 1 check (round_number between 1 and 3),
  last_number integer,
  called_numbers integer[] not null default '{}',
  winner_name text,
  winner_type text,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cast_bingo_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.cast_bingo_games(id) on delete cascade,
  player_key text not null,
  display_name text not null,
  card jsonb not null,
  marked_numbers text[] not null default '{}',
  joined_at timestamptz not null default now(),
  unique(game_id, player_key)
);

create table if not exists public.cast_bingo_calls (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.cast_bingo_games(id) on delete cascade,
  number integer not null check (number between 1 and 75),
  called_at timestamptz not null default now(),
  unique(game_id, number)
);

create table if not exists public.cast_bingo_claims (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.cast_bingo_games(id) on delete cascade,
  player_key text not null,
  display_name text not null,
  claim_type text not null default 'BINGO',
  card jsonb not null,
  marked_numbers text[] not null default '{}',
  accepted boolean not null default false,
  result_message text,
  created_at timestamptz not null default now()
);
create index if not exists cast_bingo_claims_game_idx
  on public.cast_bingo_claims(game_id, created_at desc);

-- 7. Keep updated_at current for tables that use it.
create or replace function public.cast_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists cast_state_touch on public.cast_state;
create trigger cast_state_touch before update on public.cast_state
for each row execute function public.cast_touch_updated_at();
drop trigger if exists cast_song_touch on public.cast_christmas_songs;
create trigger cast_song_touch before update on public.cast_christmas_songs
for each row execute function public.cast_touch_updated_at();
drop trigger if exists cast_track_touch on public.cast_music_tracks;
create trigger cast_track_touch before update on public.cast_music_tracks
for each row execute function public.cast_touch_updated_at();
drop trigger if exists cast_music_session_touch on public.cast_music_sessions;
create trigger cast_music_session_touch before update on public.cast_music_sessions
for each row execute function public.cast_touch_updated_at();
drop trigger if exists cast_bingo_game_touch on public.cast_bingo_games;
create trigger cast_bingo_game_touch before update on public.cast_bingo_games
for each row execute function public.cast_touch_updated_at();

-- 8. Enable Row Level Security.
alter table public.cast_state enable row level security;
alter table public.cast_events enable row level security;
alter table public.cast_christmas_songs enable row level security;
alter table public.cast_music_tracks enable row level security;
alter table public.cast_music_categories enable row level security;
alter table public.cast_music_sessions enable row level security;
alter table public.cast_music_players enable row level security;
alter table public.cast_bingo_games enable row level security;
alter table public.cast_bingo_players enable row level security;
alter table public.cast_bingo_calls enable row level security;
alter table public.cast_bingo_claims enable row level security;

-- 9. Family-test access policies. These are intentionally broad so the
-- existing anonymous Cast pages can connect while the frontend is migrated.
drop policy if exists "Cast state test access" on public.cast_state;
create policy "Cast state test access" on public.cast_state
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast events test read" on public.cast_events;
create policy "Cast events test read" on public.cast_events
for select to anon, authenticated using (true);
drop policy if exists "Cast events test insert" on public.cast_events;
create policy "Cast events test insert" on public.cast_events
for insert to anon, authenticated with check (true);

drop policy if exists "Cast songs test access" on public.cast_christmas_songs;
create policy "Cast songs test access" on public.cast_christmas_songs
for all to anon, authenticated using (true) with check (
  jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4
);

drop policy if exists "Cast music tracks test access" on public.cast_music_tracks;
create policy "Cast music tracks test access" on public.cast_music_tracks
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast music categories test access" on public.cast_music_categories;
create policy "Cast music categories test access" on public.cast_music_categories
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast music sessions test access" on public.cast_music_sessions;
create policy "Cast music sessions test access" on public.cast_music_sessions
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast music players test access" on public.cast_music_players;
create policy "Cast music players test access" on public.cast_music_players
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast bingo games test access" on public.cast_bingo_games;
create policy "Cast bingo games test access" on public.cast_bingo_games
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast bingo players test access" on public.cast_bingo_players;
create policy "Cast bingo players test access" on public.cast_bingo_players
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast bingo calls test access" on public.cast_bingo_calls;
create policy "Cast bingo calls test access" on public.cast_bingo_calls
for all to anon, authenticated using (true) with check (true);

drop policy if exists "Cast bingo claims test access" on public.cast_bingo_claims;
create policy "Cast bingo claims test access" on public.cast_bingo_claims
for all to anon, authenticated using (true) with check (true);

-- 10. Audio and image storage buckets.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('cast-audio', 'cast-audio', true, 104857600,
   array['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/aac','audio/flac','audio/x-m4a','audio/opus','application/octet-stream']),
  ('cast-media', 'cast-media', true, 52428800,
   array['image/jpeg','image/png','image/webp','image/gif','video/mp4','application/octet-stream'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Cast storage test upload" on storage.objects;
create policy "Cast storage test upload" on storage.objects
for insert to anon, authenticated
with check (bucket_id in ('cast-audio','cast-media'));
drop policy if exists "Cast storage test read" on storage.objects;
create policy "Cast storage test read" on storage.objects
for select to anon, authenticated
using (bucket_id in ('cast-audio','cast-media'));
drop policy if exists "Cast storage test update" on storage.objects;
create policy "Cast storage test update" on storage.objects
for update to anon, authenticated
using (bucket_id in ('cast-audio','cast-media'))
with check (bucket_id in ('cast-audio','cast-media'));
drop policy if exists "Cast storage test delete" on storage.objects;
create policy "Cast storage test delete" on storage.objects
for delete to anon, authenticated
using (bucket_id in ('cast-audio','cast-media'));

-- 11. Seed the shared state row used by the Cast app.
insert into public.cast_state(id, state)
values ('main', '{}'::jsonb)
on conflict (id) do nothing;

-- 12. Enable Realtime for tables used by live screens.
do $$
declare t text;
begin
  foreach t in array array[
    'cast_state','cast_events','cast_christmas_songs','cast_music_tracks',
    'cast_music_sessions','cast_music_players','cast_bingo_games',
    'cast_bingo_players','cast_bingo_calls','cast_bingo_claims'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then
        raise notice 'supabase_realtime publication not found; enable Realtime in Supabase first.';
    end;
  end loop;
end $$;

-- 13. Helpful verification query: should return the tables created above.
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name like 'cast_%'
order by table_name;
