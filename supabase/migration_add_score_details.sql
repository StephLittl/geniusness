-- Migration: details saved with a score that other players see on hover
-- (e.g. {"errors": 2, "time": 42} for Keyword, {"hints": 1, "time": 195} for Quintumble).
-- Null for games and scores without any.

alter table scores add column if not exists details jsonb;
