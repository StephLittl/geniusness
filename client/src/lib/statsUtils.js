// Helpers for the My Stats pages: date math on 'YYYY-MM-DD' strings, score
// formatting, and the aggregations the charts need.
//
// All date math runs in UTC on the date string itself, so a score dated
// 2026-03-08 is always that day regardless of the browser's time zone or DST.

const DAY_MS = 86400000

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function toMs(dateStr) {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

export function fromMs(ms) {
  return new Date(ms).toISOString().slice(0, 10)
}

export function addDays(dateStr, n) {
  return fromMs(toMs(dateStr) + n * DAY_MS)
}

export function daysBetween(a, b) {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS)
}

// Today's date in the browser's local zone, as 'YYYY-MM-DD'
export function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// 0 = Monday … 6 = Sunday
export function weekdayIndex(dateStr) {
  return (new Date(toMs(dateStr)).getUTCDay() + 6) % 7
}

export function weekStart(dateStr) {
  return addDays(dateStr, -weekdayIndex(dateStr))
}

export function monthKey(dateStr) {
  return dateStr.slice(0, 7)
}

export function formatShortDate(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}`
}

export function formatLongDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

export function formatMonth(key, withYear = true) {
  const [y, m] = key.split('-').map(Number)
  return withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1]
}

// ---- Scores ----

const TIME_GAMES = ['crossword', 'mini-crossword', 'midi-crossword', 'pyramid-scheme', 'keyword']

export function isTimeGame(game) {
  return TIME_GAMES.includes(game?.slug)
}

export function lowerIsBetter(game) {
  return (game?.score_type || 'lower_better') === 'lower_better'
}

// Format a score (or an average) the way the game is played
export function formatScore(value, game, { precise = false } = {}) {
  if (value == null || Number.isNaN(value)) return '—'
  if (isTimeGame(game)) {
    const total = Math.round(value)
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }
  if (Number.isInteger(value) && !precise) return String(value)
  const fixed = value.toFixed(Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2)
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed
}

// Label for one day's score (not an average): a failed Wordle, stored as 7, reads X
export function scoreLabel(value, game) {
  if (game?.slug === 'wordle' && Number(value) === 7) return 'X'
  return formatScore(Number(value), game)
}

// Hover text for one score on a board: the raw score when a handicap changed it,
// and any details saved with it (Keyword mistakes, Quintumble hints, Bracket City wrong guesses,
// Size It Up round scores).
// s: { score, adjusted?, details? }. Returns lines to join, possibly empty.
export function scoreHoverLines(s, game) {
  const lines = []
  const raw = Number(s.score)
  const adjusted = s.adjusted == null ? raw : Number(s.adjusted)
  if (Math.abs(adjusted - raw) > 1e-9) lines.push(`Raw score: ${scoreLabel(raw, game)}`)
  const d = s.details || {}
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (d.errors != null) lines.push(plural(d.errors, 'mistake'))
  if (d.hints != null) lines.push(plural(d.hints, 'hint'))
  if (d.wrong_guesses != null) lines.push(`${d.wrong_guesses} wrong ${d.wrong_guesses === 1 ? 'guess' : 'guesses'}`)
  if (d.clues_peeked != null) lines.push(`${d.clues_peeked} ${d.clues_peeked === 1 ? 'clue' : 'clues'} peeked`)
  if (d.answers_revealed != null) lines.push(`${d.answers_revealed} ${d.answers_revealed === 1 ? 'answer' : 'answers'} revealed`)
  const rounds = [1, 2, 3, 4, 5].map((i) => d['round_' + i]).filter((n) => n != null)
  if (rounds.length) lines.push(`Rounds: ${rounds.join(' · ')}`)
  if (d.time != null && game?.slug === 'quintumble') {
    lines.push(`Time: ${Math.floor(d.time / 60)}:${String(d.time % 60).padStart(2, '0')}`)
  }
  return lines
}

// Signed difference, e.g. "-0:12" or "+0.4"
export function formatDelta(delta, game) {
  if (delta == null || Number.isNaN(delta)) return '—'
  const sign = delta > 0 ? '+' : delta < 0 ? '−' : '±'
  return sign + formatScore(Math.abs(delta), game, { precise: true })
}

// Is a change of `delta` an improvement for this game? (null when flat)
export function isImprovement(delta, game) {
  // Changes too small to show (under half a second, or 0.005) count as flat
  if (!delta || Math.abs(delta) < (isTimeGame(game) ? 0.5 : 0.005)) return null
  return lowerIsBetter(game) ? delta < 0 : delta > 0
}

export function isBetter(a, b, game) {
  return lowerIsBetter(game) ? a < b : a > b
}

export function mean(values) {
  if (!values.length) return null
  return values.reduce((s, v) => s + v, 0) / values.length
}

export function best(scores, game) {
  return scores.reduce((b, s) => (b == null || isBetter(s.score, b.score, game) ? s : b), null)
}

// ---- Aggregations (scores are { date, score }) ----

// Weekly averages for every week from the week of `from` to the week of `to`,
// including empty weeks (avg null) so the line shows gaps honestly.
export function weeklyAverages(scores, from, to) {
  const buckets = new Map()
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) buckets.set(w, [])
  for (const s of scores) {
    const w = weekStart(s.date)
    if (buckets.has(w)) buckets.get(w).push(Number(s.score))
  }
  return [...buckets].map(([week, vals]) => ({ week, avg: mean(vals), count: vals.length }))
}

export function monthlyAverages(scores, from, to) {
  const buckets = new Map()
  for (let m = monthKey(from); m <= monthKey(to); m = nextMonth(m)) buckets.set(m, [])
  for (const s of scores) {
    const m = monthKey(s.date)
    if (buckets.has(m)) buckets.get(m).push(Number(s.score))
  }
  return [...buckets].map(([month, vals]) => ({ month, avg: mean(vals), count: vals.length }))
}

export function nextMonth(key) {
  const [y, m] = key.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

export function weekdayAverages(scores) {
  const buckets = WEEKDAYS.map(() => [])
  for (const s of scores) buckets[weekdayIndex(s.date)].push(Number(s.score))
  return WEEKDAYS.map((day, i) => ({ day, avg: mean(buckets[i]), count: buckets[i].length }))
}

// Counts per score. Small sets of whole-number scores get one bar per value;
// anything else (times, big point totals) is grouped into ~10 even bins.
export function distribution(scores, game) {
  const vals = scores.map((s) => Number(s.score))
  if (!vals.length) return []
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const discrete = vals.every(Number.isInteger) && max - min <= 12
  if (discrete) {
    const out = []
    for (let v = min; v <= max; v++) {
      out.push({ label: scoreLabel(v, game), count: vals.filter((x) => x === v).length })
    }
    return out
  }
  const step = niceStep((max - min) / 10, isTimeGame(game))
  const start = Math.floor(min / step) * step
  const out = []
  for (let lo = start; lo <= max; lo += step) {
    const hi = lo + step
    out.push({
      label: `${formatScore(lo, game)}–${formatScore(hi, game)}`,
      count: vals.filter((x) => x >= lo && x < hi).length
    })
  }
  return out
}

function niceStep(raw, isTime) {
  const candidates = isTime
    ? [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]
    : [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]
  return candidates.find((c) => c >= raw) || candidates[candidates.length - 1]
}

// Longest and current run of consecutive days with a score
export function streaks(scores, asOf) {
  const days = [...new Set(scores.map((s) => s.date))].sort()
  let longest = 0
  let run = 0
  let prev = null
  for (const d of days) {
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = d
  }
  // Current streak counts if the last play was today or yesterday
  const current = prev && daysBetween(prev, asOf) <= 1 ? run : 0
  return { longest, current }
}

// Least-squares slope of score against time, in score units per 30 days
export function trendPer30Days(scores) {
  if (scores.length < 5) return null
  const xs = scores.map((s) => toMs(s.date) / DAY_MS)
  const ys = scores.map((s) => Number(s.score))
  const mx = mean(xs)
  const my = mean(ys)
  let num = 0
  let den = 0
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  return den ? (num / den) * 30 : null
}

// Ranks each score from 0 (your worst in the set) to 1 (your best), using the
// midpoint rank for ties. Used to shade the calendar by how good a day was.
export function qualityRanks(scores, game) {
  const sorted = scores.map((s) => Number(s.score)).sort((a, b) => a - b)
  const n = sorted.length
  const rankOf = new Map()
  for (let i = 0; i < n; ) {
    let j = i
    while (j + 1 < n && sorted[j + 1] === sorted[i]) j++
    const mid = n > 1 ? (i + j) / 2 / (n - 1) : 0.5
    rankOf.set(sorted[i], lowerIsBetter(game) ? 1 - mid : mid)
    i = j + 1
  }
  return new Map(scores.map((s) => [s.date, rankOf.get(Number(s.score))]))
}
