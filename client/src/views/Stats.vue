<template>
  <div class="stats">
    <header class="page-head">
      <h1>My stats</h1>
      <p class="hint">Monthly average score for each game, all time. Click a game's name for the full breakdown.</p>
    </header>

    <section v-if="loading" class="state">Loading…</section>
    <section v-else-if="error" class="state">Couldn't load your scores. {{ error }}</section>
    <section v-else-if="!cards.length" class="state">
      No games yet. Pick some in <router-link to="/games/manage">Manage My Games</router-link>.
    </section>

    <template v-else>
      <div class="tiles">
        <div class="tile">
          <div class="tile-value">{{ summary.plays }}</div>
          <div><div class="tile-label">Puzzles played</div><div class="tile-sub">last 30 days · {{ summary.yearPlays }} past year</div></div>
        </div>
        <div class="tile">
          <div class="tile-value">{{ summary.activeDays }}<span class="of">/ 30</span></div>
          <div><div class="tile-label">Days active</div><div class="tile-sub">last 30 days</div></div>
        </div>
        <div class="tile">
          <div class="tile-value">{{ summary.streak }}</div>
          <div><div class="tile-label">Day streak</div><div class="tile-sub">in a row, any game</div></div>
        </div>
      </div>

      <div class="cards">
        <div v-for="c in cards" :key="c.game.gameid" class="card">
          <div class="card-head">
            <span class="swatch" :style="{ background: c.game.color || '#4a7c59' }" />
            <h2>
              <router-link :to="`/stats/${c.game.gameid}`" class="game-link">
                {{ c.game.name }}<span class="chev" aria-hidden="true">›</span>
              </router-link>
            </h2>
            <span class="direction">{{ c.lowerBetter ? 'lower is better' : 'higher is better' }}</span>
          </div>

          <div class="card-figures">
            <div class="fig">
              <span class="fig-value">{{ fmt(c.allAvg, c.game) }}</span>
              <span class="fig-label">avg · {{ c.allPlays }} {{ c.allPlays === 1 ? 'play' : 'plays' }}</span>
            </div>
            <div v-if="c.monthAvg == null" class="recent muted">No plays in the last 30 days</div>
            <div v-else class="recent">
              Last 30 days <strong>{{ fmt(c.monthAvg, c.game) }}</strong>
              <span
                v-if="c.delta != null"
                class="delta"
                :class="c.improved ? 'good' : c.improved === false ? 'bad' : 'flat'"
                :title="`${c.improved ? 'Better than' : c.improved === false ? 'Worse than' : 'About the same as'} the 30 days before`"
              >
                <span aria-hidden="true">{{ c.improved ? '▲' : c.improved === false ? '▼' : '■' }}</span>
                {{ formatDelta(c.delta, c.game) }}
                <span class="sr-only">{{ c.improved ? 'better' : c.improved === false ? 'worse' : 'same' }} than prior 30 days</span>
              </span>
            </div>
          </div>
          <LineChart
            :points="c.monthly"
            :x-ticks="c.xTicks"
            :format-y="(v) => fmt(v, c.game)"
            :time="c.isTime"
            :height="130"
            :aria-label="`${c.game.name} monthly average score, all time`"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import axios from 'axios'
import { useUserStore } from '../store/userStore'
import LineChart from '../components/stats/LineChart.vue'
import {
  addDays, formatDelta, formatMonth, formatScore, isImprovement, isTimeGame, lowerIsBetter,
  mean, monthlyAverages, streaks, toMs, today
} from '../lib/statsUtils'

const store = useUserStore()
const scores = ref([])
const myGames = ref([])
const loading = ref(true)
const error = ref('')

const end = today()
const start30 = addDays(end, -29)
const startPrev30 = addDays(end, -59)
const startYear = addDays(end, -364)

const fmt = (v, game) => formatScore(v, game, { precise: true })

onMounted(async () => {
  try {
    const [res, gamesRes] = await Promise.all([
      axios.get('/api/scores/stats', { params: { to: end } }), // all time
      // Your game list (picked games + league games), so games show even with no recent plays
      store.user?.id ? axios.get(`/api/user-games/${store.user.id}`).catch(() => null) : null
    ])
    scores.value = (res.data.scores || []).map((s) => ({ ...s, score: Number(s.score) }))
    myGames.value = gamesRes?.data.games || []
  } catch (err) {
    error.value = err.response?.data?.error || err.message
  } finally {
    loading.value = false
  }
})

const summary = computed(() => {
  const recent = scores.value.filter((s) => s.date >= start30)
  return {
    plays: recent.length,
    yearPlays: scores.value.filter((s) => s.date >= startYear).length,
    activeDays: new Set(recent.map((s) => s.date)).size,
    streak: streaks(scores.value, end).current
  }
})

// Every card's chart starts at your first score, so the x-axes line up across games
const chartStart = computed(() => scores.value[0]?.date || addDays(end, -364))

const cards = computed(() => {
  const byGame = new Map()
  for (const g of myGames.value) byGame.set(g.gameid, { game: g, scores: [] })
  for (const s of scores.value) {
    if (!s.game) continue
    if (!byGame.has(s.game_id)) byGame.set(s.game_id, { game: s.game, scores: [] })
    byGame.get(s.game_id).scores.push(s)
  }

  return [...byGame.values()]
    .map(({ game, scores: gs }) => {
      const month = gs.filter((s) => s.date >= start30)
      const prev = gs.filter((s) => s.date >= startPrev30 && s.date < start30)
      const monthAvg = mean(month.map((s) => s.score))
      const prevAvg = mean(prev.map((s) => s.score))
      const delta = monthAvg != null && prevAvg != null ? monthAvg - prevAvg : null

      const months = monthlyAverages(gs, chartStart.value, end)
      const monthly = months.map((m) => ({
        t: toMs(`${m.month}-15`), // plot each month at its middle
        y: m.avg,
        tip: [
          formatMonth(m.month),
          m.count ? `Avg ${fmt(m.avg, game)} · ${m.count} ${m.count === 1 ? 'play' : 'plays'}` : 'Not played'
        ]
      }))
      // Five evenly spaced month labels
      const xTicks = [0, 1, 2, 3, 4].map((k) => {
        const m = months[Math.round((k / 4) * (months.length - 1))].month
        return { t: toMs(`${m}-15`), label: formatMonth(m) }
      }).filter((t, i, arr) => i === 0 || t.t !== arr[i - 1].t) // no repeats when there are few months

      return {
        game,
        isTime: isTimeGame(game),
        lowerBetter: lowerIsBetter(game),
        monthPlays: month.length,
        monthAvg,
        allPlays: gs.length,
        allAvg: mean(gs.map((s) => s.score)),
        delta,
        improved: isImprovement(delta, game),
        monthly,
        xTicks
      }
    })
    // Most played recently first, then most played overall
    .sort((a, b) => b.monthPlays - a.monthPlays || b.allPlays - a.allPlays || a.game.name.localeCompare(b.game.name))
})
</script>

<style scoped>
.stats { max-width: 1600px; margin: 0 auto; text-align: left; }
.page-head h1 { margin: 0 0 0.15rem; font-size: 1.8rem; }
.hint { color: #666; margin: 0 0 1rem; }
.state { margin: 2rem 0; color: #666; }

.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
.tile { background: #f0f8f0; border-radius: 10px; padding: 0.55rem 1rem; display: flex; align-items: center; gap: 0.75rem; }
.tile-value { font-size: 1.6rem; font-weight: 600; color: #222; line-height: 1.1; white-space: nowrap; }
.tile-value .of { margin-left: 0.2rem; font-size: 0.9rem; font-weight: 400; color: #666; }
.tile-label { font-size: 0.85rem; color: #2d5a3d; font-weight: 500; line-height: 1.2; }
.tile-sub { font-size: 0.75rem; color: #777; line-height: 1.2; }

.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
@media (max-width: 860px) { .cards { grid-template-columns: minmax(0, 1fr); } }
.card {
  min-width: 0;
  border: 1px solid #dfe8e1;
  border-radius: 12px;
  padding: 0.7rem 1rem 0.5rem;
  background: #fff;
}
.card-head { display: flex; align-items: center; gap: 0.5rem; }
.card-head h2 { font-size: 1.05rem; margin: 0; color: #222; }
.swatch { width: 12px; height: 12px; border-radius: 3px; flex-shrink: 0; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.12); }
.direction { margin-left: auto; font-size: 0.75rem; color: #888; white-space: nowrap; }

.card-figures { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 0.25rem 1rem; margin: 0.3rem 0 0.4rem; }
.fig { display: flex; align-items: baseline; gap: 0.4rem; }
.fig-value { font-size: 1.35rem; font-weight: 600; color: #222; }
.fig-label { font-size: 0.8rem; color: #777; white-space: nowrap; }
.recent { font-size: 0.8rem; color: #555; white-space: nowrap; }
.recent strong { color: #222; font-weight: 600; }
.recent.muted { color: #888; }
.delta { margin-left: 0.4rem; font-weight: 600; }
.delta.good { color: #0a7d1f; }
.delta.bad { color: #c23434; }
.delta.flat { color: #777; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.game-link { color: #222; font-weight: 600; }
.game-link:hover { color: #2d5a3d; text-decoration: underline; text-underline-offset: 3px; }
.chev { margin-left: 0.3rem; color: #2d5a3d; }
</style>
