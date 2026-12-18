<template>
  <div class="stats-game">
    <router-link to="/stats" class="back">← My stats</router-link>

    <header class="head">
      <span class="swatch" :style="{ background: game?.color || '#4a7c59' }" />
      <h1>{{ game?.name || 'Game' }}</h1>
    </header>
    <p v-if="game" class="hint">
      {{ game.scoring_info || (lowerBetter ? 'Lower is better.' : 'Higher is better.') }}
    </p>

    <!-- Date range: one row above every chart -->
    <div class="range">
      <div class="presets" role="group" aria-label="Date range">
        <button
          v-for="p in PRESETS"
          :key="p.key"
          type="button"
          :class="{ active: activePreset === p.key }"
          @click="applyPreset(p.key)"
        >{{ p.label }}</button>
      </div>
      <div class="custom">
        <input v-model="draft.from" type="date" :max="draft.to" aria-label="From" />
        <span>to</span>
        <input v-model="draft.to" type="date" :min="draft.from" :max="todayStr" aria-label="To" />
        <button type="button" class="apply" :disabled="!draftChanged" @click="applyCustom">Apply</button>
      </div>
    </div>

    <section v-if="loading" class="state">Loading…</section>
    <section v-else-if="error" class="state">Couldn't load scores. {{ error }}</section>
    <template v-else>
      <p v-if="!scores.length" class="empty-note">
        No {{ game?.name || '' }} scores between {{ formatLongDate(range.from) }} and {{ formatLongDate(range.to) }}. Try a longer range.
      </p>
      <!-- Headline numbers -->
      <div class="tiles">
        <div class="tile">
          <div class="tile-label">Played</div>
          <div class="tile-value">{{ scores.length }}</div>
          <div class="tile-sub">{{ Math.round((scores.length / rangeDays) * 100) }}% of {{ rangeDays }} days</div>
        </div>
        <div class="tile">
          <div class="tile-label">Average</div>
          <div class="tile-value">{{ fmt(overallAvg) }}</div>
          <div class="tile-sub">median {{ fmt(median) }}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Best</div>
          <div class="tile-value">{{ bestScore ? scoreLabel(bestScore.score, game) : '—' }}</div>
          <div v-if="bestScore" class="tile-sub">{{ bestCount > 1 ? `${bestCount} times, last on ${formatShortDate(bestScore.date)}` : formatLongDate(bestScore.date) }}</div>
        </div>
        <div class="tile">
          <div class="tile-label">Streak</div>
          <div class="tile-value">{{ streak.current }}<span class="of"> {{ streak.current === 1 ? 'day' : 'days' }}</span></div>
          <div class="tile-sub">longest in range: {{ streak.longest }}</div>
        </div>
      </div>

      <!-- Improvement -->
      <section class="panel">
        <div class="panel-head">
          <h2>Are you improving?</h2>
          <p class="sub">{{ trendSentence }}</p>
        </div>

        <div v-if="halves" class="compare">
          <div>
            <div class="compare-label">First {{ halves.label }}</div>
            <div class="compare-value">{{ fmt(halves.firstAvg) }}</div>
          </div>
          <div class="arrow" aria-hidden="true">→</div>
          <div>
            <div class="compare-label">Last {{ halves.label }}</div>
            <div class="compare-value">{{ fmt(halves.lastAvg) }}</div>
          </div>
          <div class="delta" :class="halves.improved ? 'good' : halves.improved === false ? 'bad' : 'flat'">
            <span aria-hidden="true">{{ halves.improved ? '▲' : halves.improved === false ? '▼' : '■' }}</span>
            {{ formatDelta(halves.delta, game) }}
            {{ halves.improved ? 'better' : halves.improved === false ? 'worse' : 'no change' }}
          </div>
        </div>

        <div class="chart-label">
          <span class="key-line" /> {{ trendBucket === 'week' ? 'Weekly' : 'Monthly' }} average
          <span class="key-dot" /> Each day's score
          <span class="key-ref" /> Average for the range
        </div>
        <LineChart
          :points="trendPoints"
          :scatter="dailyPoints"
          :x-ticks="trendTicks"
          :ref-line="avgLine"
          :format-y="fmt"
          :time="isTime"
          :height="260"
          :aria-label="`${game?.name} score trend`"
        />
        <p class="axis-note">{{ lowerBetter ? '↓ Lower is better' : '↑ Higher is better' }}</p>
      </section>

      <section v-if="monthly.length >= 2" class="panel">
        <div class="panel-head">
          <h2>Month by month</h2>
          <p v-if="!bestMonth" class="sub">Average score for each month.</p>
          <p v-else class="sub">Best month: <strong>{{ formatMonth(bestMonth.month) }}</strong> at {{ fmt(bestMonth.avg) }} avg.</p>
        </div>
        <ColumnChart
          :bars="monthlyBars"
          :ref-line="avgLine"
          :format-y="fmt"
          :time="isTime"
          :height="220"
          :aria-label="`${game?.name} average score by month`"
        />
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>Calendar</h2>
          <p class="sub">Hover a day for details.</p>
        </div>
        <ScoreCalendar :scores="scores" :from="range.from" :to="range.to" :game="game" />
      </section>

      <div class="two-up">
        <section class="panel">
          <div class="panel-head">
            <h2>Day of the week</h2>
            <p class="sub">{{ weekdaySentence }}</p>
          </div>
          <ColumnChart
            :bars="weekdayBars"
            :ref-line="avgLine"
            :format-y="fmt"
            :time="isTime"
            :height="220"
            :aria-label="`${game?.name} average score by day of week`"
          />
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>Score distribution</h2>
            <p class="sub">How often you get each score.</p>
          </div>
          <ColumnChart
            :bars="distributionBars"
            :format-y="(v) => String(v)"
            :height="220"
            :aria-label="`${game?.name} score distribution`"
          />
        </section>
      </div>

      <section v-if="scores.length" class="panel">
        <button type="button" class="table-toggle" @click="showTable = !showTable">
          {{ showTable ? 'Hide' : 'Show' }} all {{ scores.length }} scores
        </button>
        <table v-if="showTable" class="score-table">
          <thead>
            <tr><th>Date</th><th>Day</th><th class="num">Score</th></tr>
          </thead>
          <tbody>
            <tr v-for="s in tableRows" :key="s.date">
              <td>{{ formatLongDate(s.date) }}</td>
              <td>{{ WEEKDAYS[weekdayIndex(s.date)] }}</td>
              <td class="num">{{ scoreLabel(s.score, game) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import axios from 'axios'
import LineChart from '../components/stats/LineChart.vue'
import ColumnChart from '../components/stats/ColumnChart.vue'
import ScoreCalendar from '../components/stats/ScoreCalendar.vue'
import {
  WEEKDAYS, addDays, best, daysBetween, distribution, formatDelta, formatLongDate, formatMonth,
  formatScore, formatShortDate, isBetter, isImprovement, isTimeGame, lowerIsBetter, mean,
  monthlyAverages, scoreLabel, streaks, toMs, today, trendPer30Days, weekdayAverages, weekdayIndex, weeklyAverages
} from '../lib/statsUtils'

const route = useRoute()
const router = useRouter()
const todayStr = today()

const PRESETS = [
  { key: '30d', label: '30 days', days: 30 },
  { key: '90d', label: '90 days', days: 90 },
  { key: '6m', label: '6 months', days: 182 },
  { key: '1y', label: '1 year', days: 365 },
  { key: 'all', label: 'All time' }
]

const game = ref(null)
const scores = ref([])
const loading = ref(true)
const error = ref('')
const showTable = ref(false)

// The range actually shown, and the inputs the user is editing
const range = reactive({ from: addDays(todayStr, -364), to: todayStr })
const draft = reactive({ from: range.from, to: range.to })
const draftChanged = computed(() => draft.from !== range.from || draft.to !== range.to)

const activePreset = computed(() => {
  if (route.query.range === 'all') return 'all'
  if (range.to !== todayStr) return null
  return PRESETS.find((p) => p.days && range.from === addDays(todayStr, -(p.days - 1)))?.key ?? null
})

function applyPreset(key) {
  if (key === 'all') {
    router.replace({ query: { range: 'all' } })
    return
  }
  const p = PRESETS.find((x) => x.key === key)
  router.replace({ query: { from: addDays(todayStr, -(p.days - 1)), to: todayStr } })
}

function applyCustom() {
  if (!draft.from || !draft.to || draft.from > draft.to) return
  router.replace({ query: { from: draft.from, to: draft.to } })
}

async function load() {
  const gameId = route.params.gameId
  const all = route.query.range === 'all'
  const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')
  if (!all) {
    range.from = valid(route.query.from) ? route.query.from : addDays(todayStr, -364)
    range.to = valid(route.query.to) ? route.query.to : todayStr
  }

  loading.value = true
  error.value = ''
  try {
    const params = { gameId, to: all ? todayStr : range.to }
    if (!all) params.from = range.from
    const [scoreRes, gamesRes] = await Promise.all([
      axios.get('/api/scores/stats', { params }),
      game.value ? null : axios.get('/api/league/games').catch(() => null)
    ])
    scores.value = (scoreRes.data.scores || []).map((s) => ({ date: s.date, score: Number(s.score), game: s.game }))
    game.value = scores.value[0]?.game
      || game.value
      || (gamesRes?.data.games || []).find((g) => g.gameid === gameId)
      || null
    if (all) {
      range.from = scores.value[0]?.date || addDays(todayStr, -29)
      range.to = todayStr
    }
  } catch (err) {
    error.value = err.response?.data?.error || err.message
    scores.value = []
  } finally {
    draft.from = range.from
    draft.to = range.to
    loading.value = false
  }
}

watch(() => [route.params.gameId, route.query.from, route.query.to, route.query.range], () => {
  if (route.params.gameId) load()
}, { immediate: true })

// ---- Derived stats ----

const isTime = computed(() => isTimeGame(game.value))
const lowerBetter = computed(() => lowerIsBetter(game.value))
const fmt = (v) => formatScore(v, game.value, { precise: true })

const rangeDays = computed(() => daysBetween(range.from, range.to) + 1)
const values = computed(() => scores.value.map((s) => s.score))
const overallAvg = computed(() => mean(values.value))
const median = computed(() => {
  const v = [...values.value].sort((a, b) => a - b)
  if (!v.length) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
})
const bestScore = computed(() => {
  // Most recent occurrence of the best score
  const b = best(scores.value, game.value)
  if (!b) return null
  return [...scores.value].reverse().find((s) => s.score === b.score)
})
const bestCount = computed(() => scores.value.filter((s) => s.score === bestScore.value?.score).length)
const avgLine = computed(() => (overallAvg.value == null ? null : { value: overallAvg.value, label: `avg ${fmt(overallAvg.value)}` }))
const streak = computed(() => streaks(scores.value, todayStr))

// Improvement: compare the first and last quarter of the range (min 7 days each)
const halves = computed(() => {
  if (rangeDays.value < 14) return null
  const span = Math.max(7, Math.round(rangeDays.value / 4))
  const firstEnd = addDays(range.from, span - 1)
  const lastStart = addDays(range.to, -(span - 1))
  const firstAvg = mean(scores.value.filter((s) => s.date <= firstEnd).map((s) => s.score))
  const lastAvg = mean(scores.value.filter((s) => s.date >= lastStart).map((s) => s.score))
  if (firstAvg == null || lastAvg == null) return null
  const delta = lastAvg - firstAvg
  const label = span % 7 === 0 && span <= 28 ? `${span / 7} ${span === 7 ? 'week' : 'weeks'}` : `${span} days`
  return { firstAvg, lastAvg, delta, improved: isImprovement(delta, game.value), label }
})

const trendSentence = computed(() => {
  const slope = trendPer30Days(scores.value)
  if (!scores.value.length) return 'No plays in this range yet.'
  if (slope == null) return 'Play a few more times in this range to see a trend.'
  const sd = Math.sqrt(mean(values.value.map((v) => (v - overallAvg.value) ** 2)))
  const totalChange = slope * (rangeDays.value / 30)
  if (Math.abs(totalChange) < 0.25 * sd || slope === 0) {
    return 'Holding steady: no clear trend up or down across this range.'
  }
  const better = isImprovement(slope, game.value)
  const perMonth = formatScore(Math.abs(slope), game.value, { precise: true })
  return better
    ? `Trending better, by about ${perMonth} per month on average.`
    : `Trending worse, by about ${perMonth} per month on average.`
})

// Weekly line for ranges up to ~1 year, monthly beyond that
const trendBucket = computed(() => (rangeDays.value > 400 ? 'month' : 'week'))

const trendPoints = computed(() => {
  if (trendBucket.value === 'week') {
    return weeklyAverages(scores.value, range.from, range.to).map((w) => ({
      t: toMs(w.week) + 3 * 86400000, // centre on the week
      y: w.avg,
      tip: [`Week of ${formatShortDate(w.week)}`, w.count ? `Avg ${fmt(w.avg)} · ${w.count} ${w.count === 1 ? 'play' : 'plays'}` : 'Not played']
    }))
  }
  return monthly.value.map((m) => ({
    t: toMs(`${m.month}-15`),
    y: m.avg,
    tip: [formatMonth(m.month), m.count ? `Avg ${fmt(m.avg)} · ${m.count} plays` : 'Not played']
  }))
})

const dailyPoints = computed(() => scores.value.map((s) => ({ t: toMs(s.date), y: s.score })))

const trendTicks = computed(() => {
  const start = toMs(range.from)
  const end = toMs(range.to)
  const n = 5
  const out = []
  for (let i = 0; i < n; i++) {
    const t = start + ((end - start) * i) / (n - 1)
    const d = new Date(t).toISOString().slice(0, 10)
    out.push({ t, label: rangeDays.value > 400 ? formatMonth(d.slice(0, 7)) : formatShortDate(d) })
  }
  return out
})

const monthly = computed(() => monthlyAverages(scores.value, range.from, range.to))
const bestMonth = computed(() => monthly.value
  .filter((m) => m.avg != null)
  .reduce((b, m) => (!b || isBetter(m.avg, b.avg, game.value) ? m : b), null))
const monthlyBars = computed(() => monthly.value.map((m) => ({
  label: formatMonth(m.month, monthly.value.length > 12 || m.month.endsWith('-01')),
  value: m.avg,
  emphasis: m === bestMonth.value,
  capLabel: m === bestMonth.value ? fmt(m.avg) : null,
  tip: [formatMonth(m.month), m.count ? `Avg ${fmt(m.avg)} · ${m.count} ${m.count === 1 ? 'play' : 'plays'}` : 'Not played']
})))

const weekdays = computed(() => weekdayAverages(scores.value))
const bestDay = computed(() => weekdays.value
  .filter((d) => d.avg != null)
  .reduce((b, d) => (!b || isBetter(d.avg, b.avg, game.value) ? d : b), null))
const worstDay = computed(() => weekdays.value
  .filter((d) => d.avg != null)
  .reduce((w, d) => (!w || isBetter(w.avg, d.avg, game.value) ? d : w), null))
const weekdayBars = computed(() => weekdays.value.map((d) => ({
  label: d.day,
  value: d.avg,
  emphasis: d === bestDay.value,
  capLabel: d === bestDay.value ? fmt(d.avg) : null,
  tip: [FULL_DAYS[d.day], d.count ? `Avg ${fmt(d.avg)} · ${d.count} ${d.count === 1 ? 'play' : 'plays'}` : 'Not played']
})))
const FULL_DAYS = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays' }
const weekdaySentence = computed(() => {
  if (!bestDay.value || bestDay.value === worstDay.value) return 'Average score for each day.'
  return `Best on ${FULL_DAYS[bestDay.value.day]} (${fmt(bestDay.value.avg)}), toughest on ${FULL_DAYS[worstDay.value.day]} (${fmt(worstDay.value.avg)}).`
})

const distributionBars = computed(() => distribution(scores.value, game.value).map((b) => ({
  label: b.label,
  value: b.count,
  tip: [isTime.value ? b.label : `Score ${b.label}`, `${b.count} ${b.count === 1 ? 'time' : 'times'} · ${Math.round((b.count / scores.value.length) * 100)}%`]
})))

const tableRows = computed(() => [...scores.value].reverse())
</script>

<style scoped>
.stats-game { max-width: 1100px; margin: 0 auto; text-align: left; }
.back { font-size: 0.9rem; }
.head { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.75rem; }
.head h1 { margin: 0; }
.swatch { width: 16px; height: 16px; border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.12); }
.hint { color: #666; margin: 0.25rem 0 1.25rem; }
.state { margin: 2rem 0; color: #666; }
.empty-note { background: #f7f7f2; border-radius: 8px; padding: 0.6rem 0.9rem; color: #555; margin: 0 0 1.25rem; }

.range { display: flex; flex-wrap: wrap; gap: 0.75rem 1.5rem; align-items: center; margin-bottom: 1.5rem; }
.presets { display: flex; border: 1px solid #4a7c59; border-radius: 8px; overflow: hidden; }
.presets button { border-radius: 0; padding: 0.4rem 0.8rem; font-size: 0.85rem; background: #fff; color: #2d5a3d; border: none; border-right: 1px solid #4a7c59; }
.presets button:last-child { border-right: none; }
.presets button.active { background: #2d5a3d; color: #fff; }
.presets button:not(.active):hover { background: #f0f8f0; }
.custom { display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; color: #666; }
.custom input { padding: 0.35rem 0.5rem; border: 1px solid #4a7c59; border-radius: 6px; font-family: inherit; }
.apply { padding: 0.4rem 0.9rem; font-size: 0.85rem; background: #2d5a3d; color: #fff; }
.apply:disabled { background: #b5c7ba; cursor: default; }

.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1.25rem; }
.tile { background: #f0f8f0; border-radius: 10px; padding: 0.9rem 1.1rem; }
.tile-label { font-size: 0.85rem; color: #2d5a3d; font-weight: 500; }
.tile-value { font-size: 1.8rem; font-weight: 600; color: #222; line-height: 1.2; }
.tile-value .of { margin-left: 0.2rem; font-size: 1rem; font-weight: 400; color: #666; }
.tile-sub { font-size: 0.8rem; color: #777; }

.panel { border: 1px solid #dfe8e1; border-radius: 12px; padding: 1.1rem 1.25rem; margin-bottom: 1.25rem; background: #fff; }
.panel-head h2 { font-size: 1.05rem; margin: 0; color: #222; }
.panel-head .sub { margin: 0.2rem 0 1rem; color: #666; font-size: 0.9rem; }
.two-up { display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 0 1.25rem; }

.compare { display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap; margin-bottom: 1.25rem; }
.compare-label { font-size: 0.8rem; color: #777; }
.compare-value { font-size: 1.5rem; font-weight: 600; color: #222; }
.arrow { color: #999; font-size: 1.2rem; }
.delta { font-weight: 600; font-size: 0.9rem; }
.delta.good { color: #0a7d1f; }
.delta.bad { color: #c23434; }
.delta.flat { color: #777; }

.chart-label { display: flex; align-items: center; gap: 0.4rem; font-size: 0.75rem; color: #777; margin-bottom: 0.5rem; flex-wrap: wrap; }
.key-line { width: 16px; height: 2px; background: #2d5a3d; border-radius: 1px; }
.key-dot { width: 6px; height: 6px; background: #b9c4bc; border-radius: 50%; margin-left: 0.75rem; }
.key-ref { width: 16px; border-top: 1.5px dashed #6b6b6b; margin-left: 0.75rem; }
.axis-note { font-size: 0.75rem; color: #888; margin: 0.25rem 0 0; }

.table-toggle { background: none; color: #2d5a3d; padding: 0; font-size: 0.9rem; }
.score-table { width: 100%; border-collapse: collapse; margin-top: 0.75rem; font-size: 0.9rem; }
.score-table th, .score-table td { text-align: left; padding: 0.4rem 0.5rem; border-bottom: 1px solid #e3ebe5; }
.score-table th { background: #f0f8f0; color: #2d5a3d; font-weight: 500; }
.score-table .num { text-align: right; font-variant-numeric: tabular-nums; }
</style>
