<template>
  <div class="league-card">
    <div class="league-header">
      <router-link :to="`/leagues/${league.leagueid}`" class="league-name">
        {{ league.name }}
      </router-link>
      <!-- Which day the board shows; back goes a day earlier, forward stops at today -->
      <div v-if="shownDate" class="day-nav">
        <button
          type="button"
          class="day-btn"
          aria-label="Previous day"
          :disabled="!canGoBack"
          @click="changeDay(-1)"
        >‹</button>
        <time class="day-label" :datetime="shownDate" aria-live="polite">{{ dateLabel }}</time>
        <button
          type="button"
          class="day-btn"
          aria-label="Next day"
          :disabled="isToday"
          @click="changeDay(1)"
        >›</button>
        <button v-if="!isToday" type="button" class="day-today" @click="goToToday">Today</button>
      </div>
      <span class="league-meta">
        <button
          v-if="showSettings"
          type="button"
          class="settings-btn"
          :aria-label="`Settings for ${league.name}`"
          @click="$emit('settings', league)"
        >⚙ Settings</button>
      </span>
    </div>

    <p v-if="dayError" class="day-error" role="alert">{{ dayError }}</p>
    <div v-else-if="!board" class="board-loading" aria-busy="true">
      <span v-for="n in 3" :key="n" class="skeleton-line"></span>
    </div>
    <div v-else-if="!rows.length" class="no-scores">No players yet</div>
    <div v-else class="board-scroll">
      <table class="board">
        <thead>
          <tr>
            <th class="col-rank sticky-1">#</th>
            <th class="col-player sticky-2">Player</th>
            <th class="col-pts" title="Points for the day: the sum of each game's rank. Lowest wins the day.">Pts</th>
            <th
              v-for="game in games"
              :key="game.gameid"
              class="col-game"
              :title="game.name"
            >
              {{ game.name }}
            </th>
            <th class="col-played" title="Games played that day">Played</th>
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
              :class="{ 'is-selected': isSelected(game, row), 'has-comments': commentCount(game, row) > 0 }"
              tabindex="0"
              role="button"
              :aria-label="`${game.name}, ${row.username}: ${cellLabel(game, row.userId)}. ${commentCountLabel(game, row)}`"
              :aria-expanded="isSelected(game, row)"
              @click="toggleCell(game, row)"
              @keydown.enter.prevent="toggleCell(game, row)"
              @keydown.space.prevent="toggleCell(game, row)"
            >
              <span :class="{ 'has-hover': hasHover(game, row.userId) }">{{ cellLabel(game, row.userId) }}</span>
            </td>
            <td class="col-played" :class="{ done: row.gameCount && row.played >= row.gameCount }">
              {{ row.played }}/{{ row.gameCount }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Comments on the selected cell -->
    <section v-if="selected" class="comments" :aria-label="`Comments on ${selected.username}'s ${selected.gameName}`">
      <div class="comments-header">
        <h3 class="comments-title">
          {{ selected.username }} · {{ selected.gameName }}
          <span class="comments-score">{{ selectedLabel }}</span>
        </h3>
        <button type="button" class="comments-close" aria-label="Close comments" @click="selected = null">✕</button>
      </div>

      <ul v-if="selectedComments.length" class="comment-list">
        <li v-for="c in selectedComments" :key="c.id" class="comment">
          <div class="comment-meta">
            <span class="comment-author">{{ c.authorName }}</span>
            <time class="comment-time" :datetime="c.createdAt">{{ formatTime(c.createdAt) }}</time>
            <button
              v-if="c.authorId === currentUserId"
              type="button"
              class="comment-delete"
              :disabled="deletingId === c.id"
              @click="deleteComment(c)"
            >Delete</button>
          </div>
          <p class="comment-body">{{ c.body }}</p>
        </li>
      </ul>

      <form class="comment-form" @submit.prevent="postComment">
        <input
          ref="commentInput"
          v-model="draft"
          type="text"
          class="comment-input"
          maxlength="500"
          placeholder="Add a comment…"
          aria-label="Add a comment"
          :disabled="posting"
        />
        <button type="submit" class="comment-post" :disabled="posting || !draft.trim()">Post</button>
      </form>
      <p v-if="commentError" class="comment-error" role="alert">{{ commentError }}</p>
    </section>
  </div>
</template>

<script>
import axios from 'axios'
import { scoreLabel, scoreHoverLines } from '../lib/statsUtils'

// One league's scoreboard for a day. Today comes from an entry of GET /api/standings/my
// (the standings prop); earlier days are fetched from GET /api/standings/:leagueId/day.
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
  data() {
    return {
      // A past day being shown (YYYY-MM-DD); null shows today from the standings prop
      viewDate: null,
      // Boards already fetched for past days: { date: standings for that day }
      dayCache: {},
      dayError: '',
      // Comments changed here, by date, so posts and deletes show without reloading
      localComments: {},
      // The open cell: { gameId, userId, gameName, username }
      selected: null,
      draft: '',
      posting: false,
      deletingId: null,
      commentError: ''
    }
  },
  watch: {
    // Fresh standings from the parent bring today's comments from the server
    'standings.todayComments'() {
      if (this.today) delete this.localComments[this.today]
    }
  },
  computed: {
    // Today in Eastern time: the server's day when it sends one, else worked out here
    // (an older or failed standings response has no date)
    today() {
      return (
        this.standings?.date ||
        new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(new Date())
      )
    },
    isToday() {
      return !this.viewDate || this.viewDate === this.today
    },
    shownDate() {
      return this.isToday ? this.today : this.viewDate
    },
    // The standings for the day shown; null while that day is loading
    board() {
      return this.isToday ? this.standings : this.dayCache[this.viewDate] || null
    },
    // No going back past the league's start
    canGoBack() {
      const start = this.standings?.startDate
      return !!this.shownDate && (!start || this.shownDate > start)
    },
    // "Fri, Dec 19", or "Mon, Dec 15, 2025" in other years
    dateLabel() {
      const d = this.shownDate
      if (!d) return ''
      const [y, m, day] = d.split('-').map(Number)
      const opts = { weekday: 'short', month: 'short', day: 'numeric' }
      if (y !== Number(this.today?.slice(0, 4))) opts.year = 'numeric'
      return new Date(y, m - 1, day).toLocaleDateString('en-US', opts)
    },
    comments() {
      return this.localComments[this.shownDate] ?? this.board?.todayComments ?? []
    },
    // { 'gameId:userId': number of comments }
    commentCounts() {
      const counts = {}
      for (const c of this.comments) {
        const key = `${c.gameId}:${c.userId}`
        counts[key] = (counts[key] || 0) + 1
      }
      return counts
    },
    selectedComments() {
      const sel = this.selected
      if (!sel) return []
      return this.comments.filter((c) => c.gameId === sel.gameId && c.userId === sel.userId)
    },
    selectedLabel() {
      const sel = this.selected
      if (!sel) return ''
      const game = this.games.find((g) => g.gameid === sel.gameId)
      return game ? this.cellLabel(game, sel.userId) : ''
    },
    games() {
      return this.board?.games || []
    },
    // { gameId: { userId: { score, adjusted, details } } } for today's scores;
    // adjusted is after the league's handicaps
    todayIndex() {
      const byGame = {}
      for (const sc of this.board?.todayScores || []) (byGame[sc.gameId] ||= {})[sc.userId] = sc
      return byGame
    },
    // One row per player, ordered by today's result. dayPoints is the sum of the
    // player's game ranks today, where a game they haven't played counts as last place
    // (one point per player); rank is their place for the day (ties share it).
    // Until someone in the league plays today there's nothing to rank.
    rows() {
      const s = this.board
      if (!s) return []
      const gamePoints = s.todayGamePoints || {}
      const anyoneScored = (s.todayScores || []).length > 0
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
          rank: anyoneScored ? s.todayPoints?.[p.userId] ?? null : null
        }
      })
      return rows.sort((a, b) =>
        (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.username.localeCompare(b.username)
      )
    }
  },
  methods: {
    // YYYY-MM-DD shifted by a number of days
    addDays(date, days) {
      if (!date) return null
      const d = new Date(`${date}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + days)
      return d.toISOString().slice(0, 10)
    },
    changeDay(step) {
      const target = this.addDays(this.shownDate, step)
      if (!target) return
      if (target >= this.today) return this.goToToday()
      const start = this.standings?.startDate
      if (start && target < start) return
      this.showDay(target)
    },
    goToToday() {
      this.showDay(null)
    },
    async showDay(date) {
      this.viewDate = date
      this.selected = null
      this.dayError = ''
      if (!date) return
      // A day seen before shows at once and is refreshed, since late scores can still arrive
      try {
        const res = await axios.get(`/api/standings/${this.league.leagueid}/day`, { params: { date } })
        this.dayCache[date] = res.data.standings
        delete this.localComments[date]
      } catch (err) {
        // Only report it if that day is still the one being shown
        if (this.viewDate === date) {
          this.dayError = err.response?.data?.error || 'Could not load that day'
        }
      }
    },
    isSelected(game, row) {
      return this.selected?.gameId === game.gameid && this.selected?.userId === row.userId
    },
    commentCount(game, row) {
      return this.commentCounts[`${game.gameid}:${row.userId}`] || 0
    },
    commentCountLabel(game, row) {
      const n = this.commentCount(game, row)
      return n === 1 ? '1 comment' : `${n} comments`
    },
    // Clicking the open cell again closes it
    toggleCell(game, row) {
      if (this.isSelected(game, row)) {
        this.selected = null
        return
      }
      this.selected = { gameId: game.gameid, userId: row.userId, gameName: game.name, username: row.username }
      this.draft = ''
      this.commentError = ''
      this.$nextTick(() => this.$refs.commentInput?.focus({ preventScroll: true }))
    },
    async postComment() {
      const sel = this.selected
      const body = this.draft.trim()
      if (!sel || !body || this.posting) return
      // The day can change while the post is in flight, so pin it now
      const date = this.shownDate
      const before = this.comments
      this.posting = true
      this.commentError = ''
      try {
        const res = await axios.post(`/api/league/${this.league.leagueid}/comments`, {
          gameId: sel.gameId,
          userId: sel.userId,
          date,
          body
        })
        this.localComments[date] = [...(this.localComments[date] ?? before), res.data.comment]
        this.draft = ''
      } catch (err) {
        this.commentError = err.response?.data?.error || 'Could not post the comment'
      } finally {
        this.posting = false
        this.$nextTick(() => this.$refs.commentInput?.focus())
      }
    },
    async deleteComment(c) {
      const date = this.shownDate
      const before = this.comments
      this.deletingId = c.id
      this.commentError = ''
      try {
        await axios.delete(`/api/league/${this.league.leagueid}/comments/${c.id}`)
        this.localComments[date] = (this.localComments[date] ?? before).filter((x) => x.id !== c.id)
      } catch (err) {
        this.commentError = err.response?.data?.error || 'Could not delete the comment'
      } finally {
        this.deletingId = null
      }
    },
    formatTime(iso) {
      return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    },
    todayScore(gameId, userId) {
      return this.todayIndex[gameId]?.[userId]
    },
    shownScore(s) {
      return s.adjusted == null ? s.score : s.adjusted
    },
    cellLabel(game, userId) {
      const s = this.todayScore(game.gameid, userId)
      return s === undefined ? '–' : scoreLabel(this.shownScore(s), game)
    },
    // Extra lines on hover: raw score before a handicap, Keyword mistakes, Quintumble hints
    hasHover(game, userId) {
      const s = this.todayScore(game.gameid, userId)
      return !!s && scoreHoverLines(s, game).length > 0
    },
    // Only cells with something extra get a tooltip
    cellTitle(game, row) {
      const s = this.todayScore(game.gameid, row.userId)
      const lines = s ? scoreHoverLines(s, game) : []
      return lines.length ? lines.join('\n') : null
    },
    cellStyle(game, userId) {
      // A game not played yet is shaded as the last-place rank it counts as
      const rank = this.board?.todayGamePoints?.[game.gameid]?.[userId]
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
/* A cell with more to see on hover */
.has-hover {
  text-decoration: underline dotted;
  text-underline-offset: 2px;
  cursor: help;
}
.league-card {
  padding: 1.25rem 1.5rem;
  background: white;
  border: 1px solid #4a7c59;
  border-radius: 8px;
  min-width: 0;
}
.league-header {
  display: flex;
  align-items: center;
  margin-bottom: 1rem;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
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
  margin-left: auto;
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
/* Sits beside the league name */
.day-nav {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.day-btn {
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: 1px solid #c8d6cc;
  border-radius: 6px;
  background: white;
  color: #2d5a3d;
  font: inherit;
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
}
.day-btn:hover:not(:disabled) {
  background: #f0f8f0;
}
.day-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.day-label {
  min-width: 6.5rem;
  text-align: center;
  font-size: 0.9rem;
  font-weight: 600;
  color: #2d5a3d;
}
.day-today {
  margin-left: 0.25rem;
  padding: 0.2rem 0.55rem;
  border: none;
  border-radius: 6px;
  background: none;
  color: #4a7c59;
  font: inherit;
  font-size: 0.8rem;
  text-decoration: underline;
  cursor: pointer;
}
.day-error {
  color: #a33;
  font-size: 0.85rem;
  margin: 0.5rem 0;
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
  cursor: pointer;
}
/* A small corner triangle on cells that have comments, in the cell's text colour */
.score-cell.has-comments {
  position: relative;
}
.score-cell.has-comments::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  border-style: solid;
  border-width: 0 6px 6px 0;
  border-color: transparent currentColor transparent transparent;
  opacity: 0.7;
  border-top-right-radius: 3px;
  pointer-events: none;
}
/* Only while a cell's comments are open, or when it has keyboard focus */
.score-cell.is-selected,
.score-cell:focus-visible {
  outline: 2px solid #2d5a3d;
  outline-offset: -2px;
}
.score-cell:focus:not(:focus-visible) {
  outline: none;
}
.comments {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #dfe8e1;
  font-size: 0.85rem;
}
.comments-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
}
.comments-title {
  margin: 0;
  font-size: 0.9rem;
  font-weight: 600;
  color: #2d5a3d;
}
.comments-score {
  margin-left: 0.35rem;
  font-weight: 400;
  color: #666;
  font-variant-numeric: tabular-nums;
}
.comments-close {
  border: none;
  background: none;
  color: #666;
  font-size: 0.9rem;
  cursor: pointer;
  padding: 0.15rem 0.35rem;
  border-radius: 4px;
}
.comments-close:hover {
  background: #f0f8f0;
}
.comment-list {
  list-style: none;
  margin: 0 0 0.6rem;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 16rem;
  overflow-y: auto;
}
.comment-meta {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}
.comment-author {
  font-weight: 600;
  color: #333;
}
.comment-time {
  font-size: 0.75rem;
  color: #888;
}
.comment-delete {
  margin-left: auto;
  border: none;
  background: none;
  color: #a33;
  font: inherit;
  font-size: 0.75rem;
  cursor: pointer;
  padding: 0;
}
.comment-delete:hover {
  text-decoration: underline;
}
.comment-body {
  margin: 0.1rem 0 0;
  color: #333;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.comment-form {
  display: flex;
  gap: 0.4rem;
}
.comment-input {
  flex: 1;
  min-width: 0;
  padding: 0.35rem 0.5rem;
  border: 1px solid #c8d6cc;
  border-radius: 6px;
  font: inherit;
}
.comment-input:focus {
  outline: 2px solid #4a7c59;
  outline-offset: -1px;
}
.comment-post {
  padding: 0.35rem 0.8rem;
  border: 1px solid #4a7c59;
  border-radius: 6px;
  background: #4a7c59;
  color: white;
  font: inherit;
  cursor: pointer;
}
.comment-post:disabled {
  opacity: 0.5;
  cursor: default;
}
.comment-error {
  margin: 0.4rem 0 0;
  color: #a33;
  font-size: 0.8rem;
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
