-- Migration: Comments on a league board cell (one player's score for one game on one day)
-- Run this in the Supabase SQL Editor
-- Comments belong to a league: the same score shown in two leagues has separate threads.

create table if not exists score_comment (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references league(leagueid) on delete cascade,
  game_id uuid not null references games(gameid) on delete cascade,
  -- The player whose cell it is
  subject_user_id uuid not null references users(user_id) on delete cascade,
  date date not null,
  author_id uuid not null references users(user_id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_score_comment_cell
  on score_comment(league_id, date, game_id, subject_user_id, created_at);

-- Only the server (service role) reads and writes this table
alter table score_comment enable row level security;
