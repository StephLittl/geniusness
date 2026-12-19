// League standings: loading what they need from Supabase and computing them.

const PAGE_SIZE = 1000; // Supabase's API returns at most this many rows per request

// Runs a query page by page until every row is in. buildQuery must return a fresh,
// fully ordered query each call (ordering keeps pages from overlapping).
async function fetchAll(buildQuery) {
  const rows = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(start, start + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

const normalizeDate = (d) => (typeof d === 'string' && d.length >= 10 ? d.slice(0, 10) : d);

// Scores of the given players in the given games, optionally within [from, to].
async function loadScores(supabase, userIds, gameIds, from, to) {
  if (!userIds.length || !gameIds.length) return [];
  const rows = await fetchAll(() => {
    let q = supabase
      .from('scores')
      .select('id, user_id, game_id, date, score, details')
      .in('user_id', userIds)
      .in('game_id', gameIds);
    if (from) q = q.gte('date', from);
    if (to) q = q.lte('date', to);
    return q.order('date', { ascending: true }).order('id', { ascending: true });
  });
  return rows.map((s) => ({ ...s, date: normalizeDate(s.date) }));
}

// League row, its games (all dates), players and their usernames, fetched in parallel.
async function loadLeagueContext(supabase, leagueId) {
  const [leagueRes, gamesRes, playersRes] = await Promise.all([
    supabase.from('league').select('*').eq('leagueid', leagueId).single(),
    supabase.from('league_game').select('gameid, start_date, end_date, sort_order, games(*)').eq('leagueid', leagueId),
    supabase.from('league_player').select('userid, users(user_id, username)').eq('leagueid', leagueId),
  ]);
  if (leagueRes.error || !leagueRes.data) return null;
  if (gamesRes.error) throw gamesRes.error;
  if (playersRes.error) throw playersRes.error;

  const players = playersRes.data || [];
  return {
    league: leagueRes.data,
    leagueGames: gamesRes.data || [],
    userIds: players.map((p) => p.userid),
    userMap: Object.fromEntries(players.map((p) => [p.userid, p.users || {}])),
  };
}

async function loadHandicaps(supabase, leagueId, from, to) {
  let q = supabase.from('league_handicap').select('*').eq('league_id', leagueId);
  if (to) q = q.lte('start_date', to);
  if (from) q = q.or(`end_date.is.null,end_date.gte.${from}`);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// The handicap multiplier for one player's score in a game on a date (1 when none applies).
function handicapMultiplier(handicaps, userId, gameId, date) {
  const h = handicaps.find(
    (x) =>
      x.user_id === userId &&
      x.game_id === gameId &&
      date >= x.start_date &&
      (x.end_date == null || date <= x.end_date)
  );
  if (!h) return 1;
  const [y, m, d] = date.split('-').map(Number);
  const mult = h.day_multipliers?.[String(new Date(y, m - 1, d).getDay())];
  return mult != null ? Number(mult) : 1;
}

// Tied items share a rank, and the next rank skips past them (1, 1, 3).
// rankedItems must already be sorted best-first.
function assignPoints(rankedItems, getScore) {
  const result = [];
  let i = 0;
  while (i < rankedItems.length) {
    const score = getScore(rankedItems[i]);
    let j = i;
    while (j < rankedItems.length && getScore(rankedItems[j]) === score) {
      result.push({ ...rankedItems[j], points: i + 1 });
      j++;
    }
    i = j;
  }
  return result;
}

// Each game's daily ranking earns points (1st = 1), each day's point totals are
// ranked again, and those daily ranks are summed. Lower is better throughout.
function computeStandings({ scores, leagueGames, userIds, userMap, handicaps }) {
  if (!userIds.length || !scores.length) {
    return { overallStandings: [], dailyStandings: {}, gameStandings: {} };
  }

  const gameMap = Object.fromEntries(leagueGames.map((lg) => [lg.gameid, lg.games]));
  const gamesActiveOnDate = (date) =>
    leagueGames
      .filter((lg) => lg.start_date <= date && (!lg.end_date || lg.end_date >= date))
      .map((lg) => lg.gameid);

  const getAdjustedScore = (s, date) =>
    Number(s.score) * handicapMultiplier(handicaps, s.user_id, s.game_id, date);

  const scoresByDate = {};
  for (const s of scores) (scoresByDate[s.date] ||= []).push(s);

  const gameStandings = {};
  const dailyStandings = {};
  const overallPoints = Object.fromEntries(userIds.map((id) => [id, 0]));

  for (const date of Object.keys(scoresByDate).sort()) {
    const dateScores = scoresByDate[date];
    const totals = Object.fromEntries(userIds.map((id) => [id, 0]));

    for (const gameId of gamesActiveOnDate(date)) {
      const gameScores = dateScores
        .filter((s) => s.game_id === gameId)
        .map((s) => ({ ...s, adjusted: getAdjustedScore(s, date) }));

      const isLowerBetter = gameMap[gameId]?.score_type === 'lower_better';
      gameScores.sort((a, b) => (isLowerBetter ? a.adjusted - b.adjusted : b.adjusted - a.adjusted));

      const byUser = ((gameStandings[gameId] ||= {})[date] = {});
      for (const item of assignPoints(gameScores, (s) => s.adjusted)) {
        byUser[item.user_id] = item.points;
        if (item.user_id in totals) totals[item.user_id] += item.points;
      }
      // A player with no score for this game gets the worst possible rank: one point per
      // player in the league, however many others have played it (4 players → 4 points).
      const missingPoints = userIds.length;
      for (const userId of userIds) {
        if (userId in byUser) continue;
        byUser[userId] = missingPoints;
        totals[userId] += missingPoints;
      }
    }

    const dayData = userIds
      .map((userId) => ({ userId, totalPoints: totals[userId] }))
      .sort((a, b) => a.totalPoints - b.totalPoints);
    const dayRanked = assignPoints(dayData, (d) => d.totalPoints);
    dailyStandings[date] = dayRanked;
    for (const r of dayRanked) overallPoints[r.userId] += r.points;
  }

  const overallStandings = userIds
    .map((userId) => ({
      userId,
      username: userMap[userId]?.username || '—',
      totalPoints: overallPoints[userId],
    }))
    .sort((a, b) => a.totalPoints - b.totalPoints);

  return { overallStandings, dailyStandings, gameStandings };
}

// Standings for several date ranges of one league, from a single fetch of scores.
// ranges: { [name]: { from, to } }. Returns { league, standings: { [name]: computeStandings result } }.
async function standingsForRanges(supabase, leagueId, ranges, ctx = null) {
  ctx ||= await loadLeagueContext(supabase, leagueId);
  if (!ctx) return null;

  // One fetch covering every range; a range missing an end leaves that side open
  const list = Object.values(ranges);
  const minFrom = list.every((r) => r.from) ? list.map((r) => r.from).sort()[0] : null;
  const maxTo = list.every((r) => r.to) ? list.map((r) => r.to).sort().at(-1) : null;

  const gameIds = [...new Set(ctx.leagueGames.map((lg) => lg.gameid))];
  const [scores, handicaps] = await Promise.all([
    loadScores(supabase, ctx.userIds, gameIds, minFrom, maxTo),
    loadHandicaps(supabase, leagueId, minFrom, maxTo),
  ]);

  const standings = {};
  for (const [name, { from, to }] of Object.entries(ranges)) {
    const inRange = scores.filter((s) => (!from || s.date >= from) && (!to || s.date <= to));
    standings[name] = computeStandings({ ...ctx, scores: inRange, handicaps });
  }
  return { league: ctx.league, standings, scores, handicaps };
}

module.exports = {
  fetchAll,
  loadScores,
  loadHandicaps,
  handicapMultiplier,
  loadLeagueContext,
  computeStandings,
  standingsForRanges,
};
