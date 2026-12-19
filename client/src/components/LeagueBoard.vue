<template>
  <div class="league-card">
    <div class="league-header">
      <router-link :to="`/leagues/${league.leagueid}`" class="league-name">
        {{ league.name }}
      </router-link>
      <span class="league-meta">
        {{ games.length || league.games?.length || 0 }} games
        <template v-if="periodLabel"> · period {{ periodLabel }}</template>
        · today, {{ todayLabel }}
        <button
          v-if="showSettings"
          type="button"
          class="settings-btn"
          :aria-label="`Settings for ${league.name}`"
          @click="$emit('settings', league)"
        >⚙ Settings</button>
      </span>
    </div>

    <div v-if="!standings" class="board-loading" aria-busy="true">
      <span v-for="n in 3" :key="n" class="skeleton-line"></span>
    </div>
    <div v-else-if="!rows.length" class="no-scores">No players yet</div>
    <div v-else class="board-scroll">
      <table class="board">
        <thead>
          <tr>
            <th class="col-rank sticky-1">#</th>
            <th class="col-player sticky-2">Player</th>
            <th class="col-pts" title="Today's points: the sum of each game's rank. Lowest wins the day.">Pts</th>
            <th
              v-for="game in games"
              :key="game.gameid"
              class="col-game"
              :title="game.name"
            >
              {{ game.name }}
            </th>
            <th class="col-played" title="Games played today">Played</th>
            <th class="col-total" title="Points this period. Lowest leads.">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.userId"
            :class="{ 'is-you': row.userId === currentUserId }"
          >
            <td class="col-rank sticky-1">{{ row.rank ?? '–' }}</td>
            <td class="col-player sticky-2">{{ row.username }}</td>
            <td class="col-pts">{{ row.dayPoints ?? '–' }}</td>
            <td
              v-for="game in games"
              :key="game.gameid"
              class="col-game score-cell"
              :style="cellStyle(game, row.userId)"
              :title="cellTitle(game, row)"
            >
              {{ cellLabel(game, row.userId) }}
            </td>
            <td class="col-played" :class="{ done: row.gameCount && row.played >= row.gameCount }">
              {{ row.played }}/{{ row.gameCount }}
            </td>
            <td class="col-total">{{ row.totalPoints ?? '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script>
import { scoreLabel } from '../lib/statsUtils'

// One league's scoreboard for today, built from an entry of GET /api/standings/my
export default {
  name: 'LeagueBoard',
  props: {
    league: { type: Object, required: true },
    // That league's standings; null/undefined while still loading
    standings: { type: Object, default: null },
    currentUserId: { type: [String, Number], default: null },
    // Show a Settings button that emits 'settings' with the league
    showSettings: { type: Boolean, default: false }
  },
  emits: ['settings'],
  computed: {
    games() {
      return this.standings?.games || []
    },
    todayLabel() {
      return new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })
    },
    periodLabel() {
      const { from, to } = this.standings || {}
      if (!from || !to || from === to) return ''
      const fmt = (d) => {
        const [y, m, day] = d.split('-').map(Number)
        return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      }
      return `${fmt(from)} – ${fmt(to)}`
    },
    // { gameId: { userId: score } } for today's scores
    todayIndex() {
      const byGame = {}
      for (const sc of this.standings?.todayScores || []) (byGame[sc.gameId] ||= {})[sc.userId] = sc.score
      return byGame
    },
    // One row per player, ordered by today's result. dayPoints is the sum of the
    // player's game ranks today, where a game they haven't played counts as last place
    // (one point per player); rank is their place for the day (ties share it).
    // Until someone in the league plays today there's nothing to rank.
    rows() {
      const s = this.standings
      if (!s) return []
      const gamePoints = s.todayGamePoints || {}
      const anyoneScored = (s.todayScores || []).length > 0
      const totals = Object.fromEntries((s.overallStandings || []).map((p) => [p.userId, p.totalPoints]))
      const rows = (s.players || []).map((p) => {
        const played = s.playedToday?.[p.userId] || 0
        let dayPoints = null
        if (anyoneScored) {
          dayPoints = 0
          for (const byUser of Object.values(gamePoints)) dayPoints += byUser[p.userId] || 0
        }
        return {
          ...p,
          played,
          gameCount: s.gameCount || 0,
          dayPoints,
          totalPoints: totals[p.userId] ?? null,
          rank: anyoneScored ? s.todayPoints?.[p.userId] ?? null : null
        }
      })
      return rows.sort((a, b) =>
        (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.username.localeCompare(b.username)
      )
    }
  },
  methods: {
    todayScore(gameId, userId) {
      return this.todayIndex[gameId]?.[userId]
    },
    cellLabel(game, userId) {
      const score = this.todayScore(game.gameid, userId)
      return score === undefined ? '–' : scoreLabel(score, game)
    },
    cellTitle(game, row) {
      const score = this.todayScore(game.gameid, row.userId)
      const pts = this.standings?.todayGamePoints?.[game.gameid]?.[row.userId]
      if (score === undefined) {
        return `${row.username} hasn't played ${game.name} yet${pts ? ` (counts as ${pts} pts)` : ''}`
      }
      return `${row.username} · ${game.name}: ${scoreLabel(score, game)}${pts ? ` (rank ${pts})` : ''}`
    },
    cellStyle(game, userId) {
      // A game not played yet is shaded as the last-place rank it counts as
      const rank = this.standings?.todayGamePoints?.[game.gameid]?.[userId]
      if (!rank || !game.color) return {}
      return this.shadeForRank(game.color, rank)
    },
    // Rank 1 = full game colour, then lighter; white text on dark backgrounds
    shadeForRank(hexColor, rank) {
      let hex = hexColor.replace(/^#/, '')
      if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
      if (hex.length !== 6) return {}
      const blend = [0, 0.35, 0.6, 0.8][Math.min(rank, 4) - 1]
      const [r, g, b] = [0, 2, 4].map((i) =>
        Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - blend) + 255 * blend)
      )
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
      return { backgroundColor: `rgb(${r},${g},${b})`, color: luminance < 0.55 ? 'white' : '#222' }
    }
  }
}
</script>

<style scoped>
.league-card {
  padding: 1.25rem 1.5rem;
  background: white;
  border: 1px solid #4a7c59;
  border-radius: 8px;
  min-width: 0;
}
.league-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 1rem;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.league-name {
  font-size: 1.25rem;
  font-weight: 600;
  text-decoration: none;
  color: #2d5a3d;
}
.league-name:hover {
  text-decoration: underline;
}
.league-meta {
  font-size: 0.85rem;
  color: #666;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  flex-wrap: wrap;
}
.settings-btn {
  margin-left: 0.5rem;
  padding: 0.25rem 0.6rem;
  border: 1px solid #4a7c59;
  border-radius: 6px;
  background: white;
  color: #2d5a3d;
  font: inherit;
  font-size: 0.8rem;
  cursor: pointer;
}
.settings-btn:hover {
  background: #f0f8f0;
}
.board-scroll {
  overflow-x: auto;
}
.board {
  border-collapse: separate;
  border-spacing: 0;
  width: 100%;
  font-size: 0.85rem;
}
.board th {
  font-size: 0.7rem;
  font-weight: 600;
  color: #666;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  padding: 0 0.4rem 0.4rem;
  border-bottom: 1px solid #dfe8e1;
  vertical-align: bottom;
  text-align: center;
}
.board td {
  padding: 0.35rem 0.4rem;
  border-bottom: 1px solid #f0f3f1;
  text-align: center;
  white-space: nowrap;
}
.board tbody tr:last-child td {
  border-bottom: none;
}
.board th.col-player,
.board td.col-player {
  text-align: left;
}
/* Rank and player stay put while the game columns scroll sideways */
.sticky-1,
.sticky-2 {
  position: sticky;
  background: white;
  z-index: 1;
}
.sticky-1 {
  left: 0;
}
.sticky-2 {
  left: 1.75rem;
}
.col-rank {
  width: 1.75rem;
  min-width: 1.75rem;
  max-width: 1.75rem;
  box-sizing: border-box;
  font-weight: 700;
  color: #2d5a3d;
}
.col-player {
  font-weight: 500;
  color: #333;
}
.col-pts {
  font-weight: 600;
  color: #2d5a3d;
  border-right: 1px solid #dfe8e1;
}
.col-total {
  color: #555;
  font-variant-numeric: tabular-nums;
  border-left: 1px solid #dfe8e1;
}
/* Every game column gets the same fixed width; the Player column takes any spare room */
.col-game {
  width: 5.5rem;
  min-width: 5.5rem;
  max-width: 5.5rem;
  box-sizing: border-box;
}
.board th.col-game {
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.2;
  text-transform: none;
  letter-spacing: 0;
}
.score-cell {
  font-variant-numeric: tabular-nums;
  border-left: 2px solid white;
  border-radius: 3px;
}
.col-played {
  border-left: 1px solid #dfe8e1;
  font-variant-numeric: tabular-nums;
  color: #b26a00;
}
.board th.col-played {
  color: #666;
}
.col-played.done {
  color: #2d7a3d;
  font-weight: 600;
}
.board tr.is-you td.col-rank,
.board tr.is-you td.col-player,
.board tr.is-you td.col-pts,
.board tr.is-you td.col-total,
.board tr.is-you td.col-played {
  background: #e8f5e9;
}
.no-scores {
  color: #666;
  font-style: italic;
  padding: 0.5rem;
}
.board-loading {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.skeleton-line {
  display: block;
  height: 0.85rem;
  width: 70%;
  border-radius: 4px;
  background: linear-gradient(90deg, #edf2ee 25%, #f6f9f7 50%, #edf2ee 75%);
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.4s ease-in-out infinite;
}
@keyframes skeleton-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton-line { animation: none; }
}
</style>
