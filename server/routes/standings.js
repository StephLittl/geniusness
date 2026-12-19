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
          const [r, todayComments] = await Promise.all([
            standingsForRanges(supabase, leagueid, { current: range, today: { from: today, to: today } }, ctx),
            loadComments(supabase, leagueid, today),
          ]);

          // How many of today's league games each player has a score for
          const activeToday = ctx.leagueGames.filter(
            (lg) => lg.start_date <= today && (!lg.end_date || lg.end_date >= today) && lg.games
          );
          const gamesToday = new Set(activeToday.map((lg) => lg.gameid));
          const playedToday = Object.fromEntries(ctx.userIds.map((id) => [id, 0]));
          const todayScores = [];
          for (const s of r.scores) {
            if (s.date !== today || !gamesToday.has(s.game_id) || !(s.user_id in playedToday)) continue;
            playedToday[s.user_id]++;
            todayScores.push({
              userId: s.user_id,
              gameId: s.game_id,
              score: s.score,
              adjusted: Number(s.score) * handicapMultiplier(r.handicaps, s.user_id, s.game_id, today),
              details: s.details || null,
            });
          }
          // { gameId: { userId: points } } for today (1 = best, handicaps applied)
          const todayGamePoints = Object.fromEntries(
            Object.entries(r.standings.today.gameStandings).map(([gameId, byDate]) => [gameId, byDate[today] || {}])
          );

          return [leagueid, {
            ...range,
            overallStandings: r.standings.current.overallStandings,
            players: ctx.userIds.map((userId) => ({ userId, username: ctx.userMap[userId]?.username || '—' })),
            gameCount: gamesToday.size,
            // In the league's display order (sort_order, unset last), then by name
            games: [...activeToday]
              .sort((a, b) =>
                (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) || a.games.name.localeCompare(b.games.name)
              )
              .map(({ games: g }) => ({ gameid: g.gameid, name: g.name, slug: g.slug, color: g.color, score_type: g.score_type })),
            todayScores,
            todayComments,
            todayGamePoints,
            playedToday,
            // Points each player earns for today so far (today's rank on summed game points)
            todayPoints: Object.fromEntries(
              r.standings.today.overallStandings.map((p) => [p.userId, p.totalPoints])
            ),
          }];
        })
      );
      res.json({ standings: Object.fromEntries(results.filter(Boolean)) });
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
