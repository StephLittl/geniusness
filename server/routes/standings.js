const express = require('express');
const { requireLeagueMember } = require('../lib/access');
const { getScoreDateRange } = require('../lib/periods');
const { getEasternDate } = require('../lib/dateUtils');
const { loadComments } = require('../lib/comments');
const { loadLeagueContext, standingsForRanges, handicapMultiplier } = require('../lib/standings');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// "current:2026-12-01:2026-12-18,yesterday:2026-12-17:2026-12-17" → { current: {from,to}, ... }
function parseRanges(param) {
  const ranges = {};
  for (const part of String(param).split(',')) {
    const [name, from, to] = part.split(':');
    if (!name || !DATE_RE.test(from) || !DATE_RE.test(to)) return null;
    ranges[name] = { from, to };
  }
  return Object.keys(ranges).length ? ranges : null;
}

// One league's board for a single day: who played what, each game's points and
// the day's ranking, plus that day's comments. extraRange, when given, is the
// league's current period, whose overall standings are returned too.
async function dayBoard(supabase, leagueid, ctx, day, extraRange = null) {
  const ranges = { day: { from: day, to: day } };
  if (extraRange) ranges.current = extraRange;
  const [r, todayComments] = await Promise.all([
    standingsForRanges(supabase, leagueid, ranges, ctx),
    loadComments(supabase, leagueid, day),
  ]);

  // How many of the day's league games each player has a score for
  const activeToday = ctx.leagueGames.filter(
    (lg) => lg.start_date <= day && (!lg.end_date || lg.end_date >= day) && lg.games
  );
  const gamesToday = new Set(activeToday.map((lg) => lg.gameid));
  const playedToday = Object.fromEntries(ctx.userIds.map((id) => [id, 0]));
  const todayScores = [];
  for (const s of r.scores) {
    if (s.date !== day || !gamesToday.has(s.game_id) || !(s.user_id in playedToday)) continue;
    playedToday[s.user_id]++;
    todayScores.push({
      userId: s.user_id,
      gameId: s.game_id,
      score: s.score,
      adjusted: Number(s.score) * handicapMultiplier(r.handicaps, s.user_id, s.game_id, day),
      details: s.details || null,
    });
  }
  // { gameId: { userId: points } } for the day (1 = best, handicaps applied)
  const todayGamePoints = Object.fromEntries(
    Object.entries(r.standings.day.gameStandings).map(([gameId, byDate]) => [gameId, byDate[day] || {}])
  );

  return {
    // The day shown, and how far back the board can go
    date: day,
    today: getEasternDate(),
    startDate: ctx.league.start_date || null,
    ...(extraRange ? { overallStandings: r.standings.current.overallStandings } : {}),
    players: ctx.userIds.map((userId) => ({ userId, username: ctx.userMap[userId]?.username || '—' })),
    gameCount: gamesToday.size,
    // In the league's display order (sort_order, unset last), then by name
    games: [...activeToday]
      .sort((a, b) =>
        (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || a.games.name.localeCompare(b.games.name)
      )
      .map(({ games: g }) => ({ gameid: g.gameid, name: g.name, slug: g.slug, color: g.color, score_type: g.score_type })),
    // The "today" names are kept from when the board only showed today; they mean "this day"
    todayScores,
    todayComments,
    todayGamePoints,
    playedToday,
    // Points each player earns for the day (the day's rank on summed game points)
    todayPoints: Object.fromEntries(
      r.standings.day.overallStandings.map((p) => [p.userId, p.totalPoints])
    ),
  };
}

module.exports = function (supabase) {
  const router = express.Router();

  // Current-period standings for every league the caller is in, in one request.
  // Must come before '/:leagueId'.
  router.get('/my', async (req, res) => {
    try {
      const { data: memberships, error } = await supabase
        .from('league_player')
        .select('leagueid')
        .eq('userid', req.userId);
      if (error) throw error;

      const today = getEasternDate();
      const results = await Promise.all(
        (memberships || []).map(async ({ leagueid }) => {
          const ctx = await loadLeagueContext(supabase, leagueid);
          if (!ctx) return null;
          const range = getScoreDateRange(ctx.league, 0, today);
          const board = await dayBoard(supabase, leagueid, ctx, today, range);
          return [leagueid, { ...range, ...board }];
        })
      );
      res.json({ standings: Object.fromEntries(results.filter(Boolean)) });
    } catch (err) {
      console.error('Standings error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // GET /:leagueId/day?date=YYYY-MM-DD → the board for one day (no later than today)
  router.get('/:leagueId/day', requireLeagueMember(supabase, 'leagueId'), async (req, res) => {
    const { date } = req.query;
    if (!DATE_RE.test(date || '')) return res.status(400).json({ error: 'Invalid date' });
    if (date > getEasternDate()) return res.status(400).json({ error: 'That day has not happened yet' });
    try {
      const ctx = await loadLeagueContext(supabase, req.params.leagueId);
      if (!ctx) return res.status(404).json({ error: 'League not found' });
      res.json({ standings: await dayBoard(supabase, req.params.leagueId, ctx, date) });
    } catch (err) {
      console.error('Standings error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // GET /:leagueId?from=&to=        → { league, overallStandings, dailyStandings, gameStandings }
  // GET /:leagueId?ranges=name:from:to,... → { periods: { name: overallStandings } }
  router.get('/:leagueId', requireLeagueMember(supabase, 'leagueId'), async (req, res) => {
    const { leagueId } = req.params;
    const { from, to, ranges: rangesParam } = req.query;

    try {
      if (rangesParam) {
        const ranges = parseRanges(rangesParam);
        if (!ranges) return res.status(400).json({ error: 'Invalid ranges' });
        const r = await standingsForRanges(supabase, leagueId, ranges);
        if (!r) return res.status(404).json({ error: 'League not found' });
        const periods = Object.fromEntries(
          Object.entries(r.standings).map(([name, s]) => [name, s.overallStandings])
        );
        return res.json({ periods });
      }

      const r = await standingsForRanges(supabase, leagueId, { all: { from, to } });
      if (!r) return res.status(404).json({ error: 'League not found' });
      res.json({ league: r.league, ...r.standings.all });
    } catch (err) {
      console.error('Standings error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
