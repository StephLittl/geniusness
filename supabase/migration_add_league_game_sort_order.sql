-- Migration: Display order of games within a league
-- sort_order: position of the game on the league's boards (0 = first). Set on the
-- active row (end_date IS NULL); NULL sorts last, then by game name.
-- Run this in the Supabase SQL Editor

ALTER TABLE league_game ADD COLUMN IF NOT EXISTS sort_order integer;

-- Backfill: number each league's games alphabetically, the order the boards used until now
UPDATE league_game lg
SET sort_order = ordered.pos
FROM (
  SELECT lg2.id,
         row_number() OVER (PARTITION BY lg2.leagueid ORDER BY g.name) - 1 AS pos
  FROM league_game lg2
  JOIN games g ON g.gameid = lg2.gameid
) ordered
WHERE ordered.id = lg.id
  AND lg.sort_order IS NULL;
