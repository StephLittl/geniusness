const express = require('express');
const { requireLeagueMember } = require('../lib/access');
const { getScoreDateRange } = require('../lib/periods');
const { loadLeagueContext, standingsForRanges } = require('../lib/standings');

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

      const results = await Promise.all(
        (memberships || []).map(async ({ leagueid }) => {
          const ctx = await loadLeagueContext(supabase, leagueid);
          if (!ctx) return null;
          const range = getScoreDateRange(ctx.league);
          const r = await standingsForRanges(supabase, leagueid, { current: range }, ctx);
          return [leagueid, { ...range, overallStandings: r.standings.current.overallStandings }];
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
