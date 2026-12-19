-- Migration: Add the NYT Midi crossword
-- Run this in the Supabase SQL Editor
-- Score is the solve time in seconds, like the Crossword and Mini. The extension sends it;
-- the share parser handles it in code, so no game_share_parsers row is needed.

INSERT INTO games (name, slug, score_type, color, scoring_info) VALUES
  ('Midi Crossword', 'midi-crossword', 'lower_better', '#000000', 'Time in minutes and seconds. Lower is better.')
ON CONFLICT (slug) DO NOTHING;
