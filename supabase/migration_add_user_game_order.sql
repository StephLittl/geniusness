-- Migration: Per-user display order of games
-- game_order: the user's games (their own picks and their league games) in the order
-- they arranged them on Manage My Games. Games not listed sort last, by name.
-- Kept on users rather than user_games so league games can be ordered without
-- becoming the user's own picks.
-- Run this in the Supabase SQL Editor

ALTER TABLE users ADD COLUMN IF NOT EXISTS game_order uuid[];
