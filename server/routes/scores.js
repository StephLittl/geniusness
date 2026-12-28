const express = require('express');
const { requireLeagueMember, requireSelf } = require('../lib/access');
const { loadScores, loadHandicaps, handicapMultiplier } = require('../lib/standings');

// Extra facts about a score shown to other players (e.g. { errors: 2 } for Keyword,
// { hints: 1 } for Quintumble, { round_1: 75, ... } for Size It Up): a flat object of numbers, or null.
function cleanDetails(details) {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
  const out = {};
  for (const [k, v] of Object.entries(details)) {
    const n = Number(v);
    if (/^[a-z_][a-z0-9_]{0,19}$/i.test(k) && v !== null && v !== '' && Number.isFinite(n)) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}
const { getEasternDate, addDays } = require('../lib/dateUtils');

module.exports = function (supabase) {
  const router = express.Router();

  router.post('/daily', async (req, res) => {
    const user_id = req.userId;
    const { game_id, score, date, details } = req.body;

    if (!game_id || score == null) {
      return res.status(400).json({ error: 'Missing game_id or score' });
    }

    // Convert score to number if it's a string
    const scoreNum = typeof score === 'string' ? parseFloat(score) : Number(score);
    if (isNaN(scoreNum)) {
      return res.status(400).json({ error: 'Score must be a valid number' });
    }

    // Today (Eastern) unless a puzzle date is given: the extension sends one for games whose
    // puzzle can belong to another day (the NYT crossword comes out the evening before).
    // Only yesterday, today or tomorrow are accepted, so old puzzles can't be backfilled.
    const today = getEasternDate();
    let easternDate = today;
    if (date != null) {
      if (![addDays(today, -1), today, addDays(today, 1)].includes(date)) {
        return res.status(400).json({ error: 'Scores can only be saved for yesterday, today or tomorrow' });
      }
      easternDate = date;
    }

    // Save score (one per user/game/date, league-agnostic)
    const { data, error } = await supabase
      .from('scores')
      .upsert([{
        user_id,
        game_id,
        date: easternDate,
        score: scoreNum,
        details: cleanDetails(details)
      }], {
        onConflict: ['user_id', 'game_id', 'date'],
      })
      .select()
      .single();

    if (error) {
      console.error('Daily score save error:', error);
      return res.status(400).json({ error: error.message });
    }
    
    res.status(201).json({ score: data });
  });

  router.post('/', async (req, res) => {
    const user_id = req.userId;
    const { game_id, date, score, details } = req.body;

    if (!game_id || !date || score == null) {
      return res.status(400).json({ error: 'Missing game_id, date, or score' });
    }

    // Convert score to number if it's a string
    const scoreNum = typeof score === 'string' ? parseFloat(score) : Number(score);
    if (isNaN(scoreNum)) {
      return res.status(400).json({ error: 'Score must be a valid number' });
    }

    // Save score (league-agnostic)
    const { data, error } = await supabase
      .from('scores')
      .upsert([{ user_id, game_id, date, score: scoreNum, details: cleanDetails(details) }], {
        onConflict: ['user_id', 'game_id', 'date'],
      })
      .select()
      .single();

    if (error) {
      console.error('Score save error:', error);
      return res.status(400).json({ error: error.message });
    }
    
    res.status(201).json(data ?? { user_id, game_id, date, score: scoreNum });
  });

  router.get('/stats', async (req, res) => {
    const userId = req.userId;
    const { leagueId, gameId, from, to } = req.query;

    // Build base query (a fresh builder per page; see paging below)
    let leagueUserIds = null;

    // If filtering by league, we need to join through league_player
    if (leagueId) {
      // Get all users in this league
      const { data: leaguePlayers } = await supabase
        .from('league_player')
        .select('userid')
        .eq('leagueid', leagueId);
      
      leagueUserIds = (leaguePlayers || []).map(p => p.userid);
      
      // Only include scores from users in this league
      if (leagueUserIds.length === 0) {
        // No players in league, return empty
        return res.json({ scores: [] });
      }
    }
    
    const buildQuery = () => {
      let q = supabase
        .from('scores')
        .select('id, user_id, game_id, date, score, created_at')
        .eq('user_id', userId)
        .order('date', { ascending: true })
        .order('id', { ascending: true });
      if (leagueUserIds) q = q.in('user_id', leagueUserIds);
      if (gameId) q = q.eq('game_id', gameId);
      if (from) q = q.gte('date', from);
      if (to) q = q.lte('date', to);
      return q;
    };

    // Supabase caps a response at 1000 rows, and "all time" stats go past
    // that, so read in pages until a short page comes back.
    const PAGE = 1000;
    const scores = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
      if (error) return res.status(400).json({ error: error.message });
      scores.push(...(data || []));
      if (!data || data.length < PAGE) break;
    }

    let games = [];
    const gids = [...new Set((scores || []).map((s) => s.game_id))];
    if (gids.length) {
      const { data: g } = await supabase.from('games').select('gameid, name, slug, score_type, color, scoring_info').in('gameid', gids);
      games = g || [];
    }
    const gameMap = Object.fromEntries(games.map((g) => [g.gameid, g]));

    const withGame = (scores || []).map((s) => ({
      ...s,
      game: gameMap[s.game_id] || null,
    }));

    res.json({ scores: withGame });
  });

  router.get('/league/:league_id', requireLeagueMember(supabase, 'league_id'), async (req, res) => {
    const { league_id } = req.params;
    const { from, to } = req.query;

    const [playersRes, gamesRes] = await Promise.all([
      supabase.from('league_player').select('userid').eq('leagueid', league_id),
      supabase.from('league_game').select('gameid').eq('leagueid', league_id),
    ]);
    if (playersRes.error) return res.status(400).json({ error: playersRes.error.message });
    if (gamesRes.error) return res.status(400).json({ error: gamesRes.error.message });

    const userIds = (playersRes.data || []).map((p) => p.userid);
    const gameIds = [...new Set((gamesRes.data || []).map((g) => g.gameid))];

    try {
      // Only this league's games, and every page of them (one request caps at 1000 rows)
      // adjusted: the score after this league's handicaps (equal to score when none apply)
      const [scores, handicaps] = await Promise.all([
        loadScores(supabase, userIds, gameIds, from, to),
        loadHandicaps(supabase, league_id, from, to),
      ]);
      const withAdjusted = scores.map((s) => ({
        ...s,
        adjusted: Number(s.score) * handicapMultiplier(handicaps, s.user_id, s.game_id, s.date),
      }));
      res.json({ scores: withAdjusted });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  router.get('/today/:userId', requireSelf, async (req, res) => {
    const { userId } = req.params;
    // Today (Eastern) unless ?date= names yesterday or tomorrow, the days a score can still be saved for
    const today = getEasternDate();
    let date = today;
    if (req.query.date != null) {
      if (![addDays(today, -1), today, addDays(today, 1)].includes(req.query.date)) {
        return res.status(400).json({ error: 'Date must be yesterday, today or tomorrow' });
      }
      date = req.query.date;
    }

    const { data: scores, error } = await supabase
      .from('scores')
      .select('id, user_id, game_id, date, score')
      .eq('user_id', userId)
      .eq('date', date);
    if (error) {
      return res.status(400).json({ error: error.message });
    }
    
    // Enrich with game data
    const gids = [...new Set((scores || []).map(s => s.game_id))];
    
    let games = [];
    if (gids.length) {
      const { data: g } = await supabase.from('games').select('*').in('gameid', gids);
      games = g || [];
    }
    
    const gameMap = Object.fromEntries(games.map(g => [g.gameid, g]));
    
    const enriched = (scores || []).map(s => ({
      ...s,
      game: gameMap[s.game_id] || null
    }));
    
    // Return the enriched scores
    res.json({ scores: enriched || [] });
  });

  router.get('/:league_id/:date', requireLeagueMember(supabase, 'league_id'), async (req, res) => {
    const { league_id, date } = req.params;

    // Get all users in this league
    const { data: leaguePlayers, error: playersError } = await supabase
      .from('league_player')
      .select('userid')
      .eq('leagueid', league_id);
    
    if (playersError) return res.status(400).json({ error: playersError.message });
    
    const leagueUserIds = (leaguePlayers || []).map(p => p.userid);
    
    if (leagueUserIds.length === 0) {
      return res.json([]);
    }

    // Get scores for users in this league for the specified date
    const { data, error } = await supabase
      .from('scores')
      .select('*')
      .in('user_id', leagueUserIds)
      .eq('date', date);

    if (error) return res.status(400).json({ error: error.message });
    res.json(data || []);
  });

  return router;
};
