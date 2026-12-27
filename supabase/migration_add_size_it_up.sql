-- Migration: Add Size It Up (Magnitudle, https://magnitudle.com/size-it-up)
-- Run this in the Supabase SQL Editor
-- Score is total points out of 500 (five rounds of up to 100), from the share text's
-- "Score: 374/500" line. The share parser handles it in code, so no game_share_parsers row is needed.

INSERT INTO games (name, slug, score_type, color, scoring_info) VALUES
  ('Size It Up', 'size-it-up', 'higher_better', '#e5484d', 'Points out of 500 (five rounds of up to 100). Higher is better.')
ON CONFLICT (slug) DO NOTHING;
