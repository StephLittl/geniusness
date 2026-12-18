const { getEasternDate } = require('./dateUtils');

// Server copy of the client's getScoreDateRange (client/src/views/LeagueView.vue).
// Returns { from, to } (YYYY-MM-DD) for a league's period. periodOffset: 0 = current, -1 = previous.
function getScoreDateRange(league, periodOffset = 0, today = getEasternDate()) {
  const startDate = league.start_date || today;
  const endDate = league.end_date || today;

  const fmt = (d) => {
    const yy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  };
  const addDays = (dateStr, delta) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + delta);
    return fmt(date);
  };

  if (league.league_type === 'periodic' && league.reset_period) {
    const [y, m, d] = today.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    let from, to;
    if (league.reset_period === 'weekly') {
      const sun = new Date(date);
      sun.setDate(sun.getDate() - date.getDay() + periodOffset * 7);
      const sat = new Date(sun);
      sat.setDate(sat.getDate() + 6);
      from = fmt(sun);
      to = fmt(sat);
    } else if (league.reset_period === 'monthly') {
      const ref = new Date(y, m - 1 + periodOffset, 1);
      from = fmt(new Date(ref.getFullYear(), ref.getMonth(), 1));
      to = fmt(new Date(ref.getFullYear(), ref.getMonth() + 1, 0));
    } else if (league.reset_period === 'yearly') {
      from = fmt(new Date(y + periodOffset, 0, 1));
      to = fmt(new Date(y + periodOffset, 11, 31));
    } else {
      from = addDays(today, -29 + periodOffset * 30);
      to = addDays(today, periodOffset * 30);
    }
    if (periodOffset === 0 && to > today) to = today;
    if (periodOffset > 0) { from = today; to = today; }
    from = from < startDate ? startDate : from;
    to = endDate && to > endDate ? endDate : to;
    if (from > to) from = to;
    return { from, to };
  }

  const from = addDays(today, -29 + periodOffset * 30);
  const to = periodOffset === 0 ? today : addDays(today, periodOffset * 30);
  let fromClamped = from < startDate ? startDate : from;
  let toClamped = endDate && to > endDate ? endDate : to;
  if (periodOffset > 0) toClamped = today;
  if (fromClamped > toClamped) fromClamped = toClamped;
  return { from: fromClamped, to: toClamped };
}

module.exports = { getScoreDateRange };
