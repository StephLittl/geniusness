<template>
  <div class="home-page">
    <div class="main-content">
      <div class="title-row">
        <h1 class="page-title">Daily Scores</h1>
        <!-- Scores can be saved for yesterday, today or tomorrow, so the arrows stop there -->
        <div class="day-nav" role="group" aria-label="Choose the day to enter scores for">
          <button
            type="button"
            class="day-arrow"
            :disabled="dayOffset <= -1"
            @click="changeDay(-1)"
            aria-label="Previous day"
            title="Previous day"
          >‹</button>
          <span class="day-label" :class="{ 'not-today': dayOffset !== 0 }" aria-live="polite">
            <strong>{{ dayName }}</strong>
            <span class="day-date">{{ dayDateLabel }}</span>
          </span>
          <button
            type="button"
            class="day-arrow"
            :disabled="dayOffset >= 1"
            @click="changeDay(1)"
            aria-label="Next day"
            title="Next day"
          >›</button>
        </div>
      </div>

      <!-- Placeholder cards the same size as the real ones, so nothing jumps when data arrives -->
      <section v-if="loading" class="daily-scores" aria-busy="true" aria-label="Loading your games">
        <div class="score-entries">
          <div v-for="n in skeletonGameCount" :key="n" class="score-entry skeleton-card">
            <div class="skeleton-line skeleton-title"></div>
            <div class="skeleton-line skeleton-input"></div>
          </div>
        </div>
      </section>
      <template v-else>
        <!-- Daily Score Entry -->
        <section class="daily-scores">
          <div v-if="userGames.length === 0" class="empty">
            <p>No games selected. <router-link to="/games/select">Select your games</router-link></p>
          </div>
          <template v-else>
          <!-- Games already scored today shrink to a chip; Re-enter turns one back into a full card -->
          <div v-if="doneGames.length" class="done-games">
            <span v-if="pendingGames.length" class="done-label">Done {{ dayOffset === 0 ? 'today' : dayName.toLowerCase() }}</span>
            <div
              v-for="game in doneGames"
              :key="game.gameid"
              class="done-chip"
              :style="{ borderLeftColor: game.color || '#4a7c59' }"
            >
              <span class="done-name">{{ game.name }}</span>
              <span class="done-score" :style="{ color: game.color || '#2d5a3d' }">
                {{ formatScore(todayScoresByGame[String(game.gameid)].score, game.slug) }}
              </span>
              <button
                type="button"
                class="done-edit"
                @click="showReenter(game.gameid)"
                :title="`Re-enter ${game.name}`"
                :aria-label="`Re-enter ${game.name}`"
              >✎</button>
            </div>
          </div>
          <div v-if="pendingGames.length" class="score-entries">
            <div v-for="game in pendingGames" :key="game.gameid" class="score-entry" :style="{ borderLeftColor: game.color || '#4a7c59' }">
              <div class="entry-form">
                <div class="game-header">
                  <label>{{ game.name }}</label>
                  <span
                    v-if="game.slug === 'wordle' && startingWord && dayOffset === 0"
                    class="starting-word"
                    :title="`Today's starting word for ${startingWordLeague}`"
                  >Start: <strong>{{ startingWord }}</strong></span>
                  <div class="info-tooltip" v-if="game.scoring_info">
                    <span class="info-icon">i</span>
                    <div class="tooltip-content">{{ formatScoringInfo(game.scoring_info) }}</div>
                  </div>
                  <button 
                    v-if="reenteringGame === game.gameid" 
                    type="button" 
                    @click="cancelReenter" 
                    class="cancel-btn-top"
                    title="Cancel"
                  >
                    ×
                  </button>
                  <a
                    v-if="gameUrl(game.slug)"
                    :href="gameUrl(game.slug)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="game-link"
                    :title="`Open ${game.name}`"
                    :aria-label="`Open ${game.name} in a new tab`"
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M14 4h6v6" />
                      <path d="M20 4l-9 9" />
                      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                    </svg>
                  </a>
                </div>
                <!-- Show input fields if no score exists OR if re-entering -->
                <template v-if="!todayScoresByGame || !todayScoresByGame[String(game.gameid)] || reenteringGame === game.gameid">
                  <div v-if="hasParseOption(game.slug)" class="entry-mode-toggle">
                    <button
                      type="button"
                      @click="setEntryMode(game.gameid, 'manual')"
                      :class="{ active: (reenteringGame === game.gameid ? reenterForm.entryMode : scoreForms[game.gameid].entryMode) !== 'paste' }"
                    >
                      Manual
                    </button>
                    <button
                      type="button"
                      @click="setEntryMode(game.gameid, 'paste')"
                      :class="{ active: (reenteringGame === game.gameid ? reenterForm.entryMode : scoreForms[game.gameid].entryMode) === 'paste' }"
                    >
                      Paste Share
                    </button>
                  </div>
                  <div v-if="(reenteringGame === game.gameid ? reenterForm.entryMode : scoreForms[game.gameid].entryMode) !== 'paste'" class="input-row">
                  <!-- Time input (minutes/seconds) for Crossword and Pyramid Scheme -->
                  <template v-if="getInputType(game.slug) === 'time'">
                    <div class="time-inputs">
                      <input
                        v-if="reenteringGame !== game.gameid"
                        v-model.number="scoreForms[game.gameid].minutes"
                        type="number"
                        min="0"
                        placeholder="Min"
                        class="no-spinner time-input"
                      />
                      <input
                        v-else
                        v-model.number="reenterForm.minutes"
                        type="number"
                        min="0"
                        placeholder="Min"
                        class="no-spinner time-input"
                      />
                      <span>:</span>
                      <input
                        v-if="reenteringGame !== game.gameid"
                        v-model.number="scoreForms[game.gameid].seconds"
                        type="number"
                        min="0"
                        max="59"
                        placeholder="Sec"
                        class="no-spinner time-input"
                      />
                      <input
                        v-else
                        v-model.number="reenterForm.seconds"
                        type="number"
                        min="0"
                        max="59"
                        placeholder="Sec"
                        class="no-spinner time-input"
                      />
                    </div>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="!scoreForms[game.gameid].minutes && !scoreForms[game.gameid].seconds"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                  <!-- Keyword input (time + errors) -->
                  <template v-else-if="getInputType(game.slug) === 'keyword'">
                    <div class="keyword-inputs">
                      <input
                        v-if="reenteringGame !== game.gameid"
                        v-model.number="scoreForms[game.gameid].time"
                        type="number"
                        min="0"
                        placeholder="Time (seconds)"
                        class="no-spinner"
                      />
                      <input
                        v-else
                        v-model.number="reenterForm.time"
                        type="number"
                        min="0"
                        placeholder="Time (seconds)"
                        class="no-spinner"
                      />
                      <input
                        v-if="reenteringGame !== game.gameid"
                        v-model.number="scoreForms[game.gameid].errors"
                        type="number"
                        min="0"
                        placeholder="Errors"
                        class="no-spinner"
                      />
                      <input
                        v-else
                        v-model.number="reenterForm.errors"
                        type="number"
                        min="0"
                        placeholder="Errors"
                        class="no-spinner"
                      />
                    </div>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="(scoreForms[game.gameid].time == null || scoreForms[game.gameid].time === '') && (scoreForms[game.gameid].errors == null || scoreForms[game.gameid].errors === '')"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                  <!-- Spelling Bee input (0, 1, or 2) -->
                  <template v-else-if="getInputType(game.slug) === 'spelling_bee'">
                    <select 
                      v-if="reenteringGame !== game.gameid"
                      v-model="scoreForms[game.gameid].rank" 
                      class="spelling-bee-select"
                    >
                      <option value="">Select rank</option>
                      <option value="0">No Genius</option>
                      <option value="1">Genius</option>
                      <option value="2">Queen Bee</option>
                    </select>
                    <select 
                      v-else
                      v-model="reenterForm.rank" 
                      class="spelling-bee-select"
                    >
                      <option value="">Select rank</option>
                      <option value="0">No Genius</option>
                      <option value="1">Genius</option>
                      <option value="2">Queen Bee</option>
                    </select>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="scoreForms[game.gameid].rank === ''"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                  <!-- Connections dropdown (0-3 mistakes, failed) -->
                  <template v-else-if="getInputType(game.slug) === 'connections'">
                    <select 
                      v-if="reenteringGame !== game.gameid"
                      v-model="scoreForms[game.gameid].mistakes" 
                      class="connections-select"
                    >
                      <option value="">Select mistakes</option>
                      <option value="0">0 mistakes</option>
                      <option value="1">1 mistake</option>
                      <option value="2">2 mistakes</option>
                      <option value="3">3 mistakes</option>
                      <option value="4">Failed</option>
                    </select>
                    <select 
                      v-else
                      v-model="reenterForm.mistakes" 
                      class="connections-select"
                    >
                      <option value="">Select mistakes</option>
                      <option value="0">0 mistakes</option>
                      <option value="1">1 mistake</option>
                      <option value="2">2 mistakes</option>
                      <option value="3">3 mistakes</option>
                      <option value="4">Failed</option>
                    </select>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="scoreForms[game.gameid].mistakes === ''"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                  <!-- Wordle dropdown (0-6) -->
                  <template v-else-if="getInputType(game.slug) === 'wordle'">
                    <select 
                      v-if="reenteringGame !== game.gameid"
                      v-model="scoreForms[game.gameid].guesses" 
                      class="wordle-select"
                    >
                      <option value="">Select guesses</option>
                      <option value="1">1 guess</option>
                      <option value="2">2 guesses</option>
                      <option value="3">3 guesses</option>
                      <option value="4">4 guesses</option>
                      <option value="5">5 guesses</option>
                      <option value="6">6 guesses</option>
                      <option value="0">Failed</option>
                    </select>
                    <select 
                      v-else
                      v-model="reenterForm.guesses" 
                      class="wordle-select"
                    >
                      <option value="">Select guesses</option>
                      <option value="1">1 guess</option>
                      <option value="2">2 guesses</option>
                      <option value="3">3 guesses</option>
                      <option value="4">4 guesses</option>
                      <option value="5">5 guesses</option>
                      <option value="6">6 guesses</option>
                      <option value="0">Failed</option>
                    </select>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="scoreForms[game.gameid].guesses === ''"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                  <!-- Standard score input -->
                  <template v-else>
                    <input
                      v-if="reenteringGame !== game.gameid"
                      v-model.number="scoreForms[game.gameid].score"
                      type="number"
                      step="any"
                      placeholder="Enter score"
                      required
                      class="no-spinner"
                    />
                    <input
                      v-else
                      v-model.number="reenterForm.score"
                      type="number"
                      step="any"
                      placeholder="Enter score"
                      required
                      class="no-spinner"
                    />
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="submitScore(game.gameid)"
                      :disabled="scoreForms[game.gameid].score == null || scoreForms[game.gameid].score === ''"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </template>
                </div>
                  <div v-else-if="hasParseOption(game.slug) && (reenteringGame === game.gameid ? reenterForm.entryMode : scoreForms[game.gameid].entryMode) === 'paste'" class="paste-row">
                    <textarea
                      v-if="reenteringGame !== game.gameid"
                      v-model="scoreForms[game.gameid].shareText"
                      placeholder="Paste share text"
                      class="paste-textarea"
                    ></textarea>
                    <textarea
                      v-else
                      v-model="reenterForm.shareText"
                      placeholder="Paste share text"
                      class="paste-textarea"
                    ></textarea>
                    <button
                      v-if="reenteringGame !== game.gameid"
                      type="button"
                      @click="parseAndSave(game.gameid)"
                      :disabled="!scoreForms[game.gameid].shareText"
                    >
                      Save
                    </button>
                    <button v-else type="button" @click="updateScore(game.gameid)">Re-enter</button>
                  </div>
                </template>
              </div>
            </div>
          </div>
          </template>
        </section>
      </template>

      <!-- League scoreboards: same table as the Leagues page -->
      <section class="home-leagues">
        <div class="home-leagues-header">
          <h2>My Leagues</h2>
        </div>
        <div v-if="loading" class="home-leagues-list" aria-busy="true">
          <div v-for="n in 2" :key="n" class="skeleton-league">
            <div class="skeleton-line skeleton-title"></div>
            <div class="skeleton-line skeleton-short"></div>
            <div class="skeleton-line skeleton-short"></div>
          </div>
        </div>
        <div v-else-if="displayedLeagues.length === 0" class="empty-leagues">
          <p>No leagues yet. <router-link to="/leagues" class="btn-link">Create or join one</router-link></p>
        </div>
        <div v-else class="home-leagues-list">
          <LeagueBoard
            v-for="league in displayedLeagues"
            :key="league.leagueid"
            :league="league"
            :standings="leagueStandings[league.leagueid] || null"
            :current-user-id="store.user?.id"
          />
        </div>
      </section>
    </div>

  </div>
</template>

<script>
import { useRouter } from 'vue-router'
import { useUserStore } from '../store/userStore'
import { storeToRefs } from 'pinia'
import axios from 'axios'
import LeagueBoard from '../components/LeagueBoard.vue'

// Where each game is played, keyed by slug
const GAME_URLS = {
  'bracket-city': 'https://www.theatlantic.com/games/bracket-city/',
  connections: 'https://www.nytimes.com/games/connections',
  crossword: 'https://www.nytimes.com/crosswords/game/daily',
  flashback: 'https://www.theatlantic.com/games/flashback/',
  keyword: 'https://www.washingtonpost.com/games/keyword/',
  'mini-crossword': 'https://www.nytimes.com/crosswords/game/mini',
  'midi-crossword': 'https://www.nytimes.com/crosswords/game/midi',
  'pyramid-scheme': 'https://www.buzzfeed.com/pyramid-scheme',
  quintumble: 'https://quintumble.com/',
  'size-it-up': 'https://magnitudle.com/size-it-up',
  'spelling-bee': 'https://www.nytimes.com/puzzles/spelling-bee',
  strands: 'https://www.nytimes.com/games/strands',
  waffle: 'https://wafflegame.net/daily',
  wordle: 'https://www.nytimes.com/games/wordle'
}

export default {
  components: { LeagueBoard },
  data() {
    return {
      leagues: [],
      userGames: [],
      todayScores: [],
      // Day the cards show and save to: -1 yesterday, 0 today, 1 tomorrow
      dayOffset: 0,
      loading: true,
      scoreForms: {},
      reenteringGame: null,
      reenterForm: { score: '' },
      leagueStandings: {},
      startingWord: null,
      startingWordLeague: null,
      // How many placeholder cards to show while loading: last visit's game count
      skeletonGameCount: Math.min(Math.max(Number(localStorage.getItem('home.gameCount')) || 3, 1), 12),
    }
  },
  setup() {
    const store = useUserStore()
    const { user } = storeToRefs(store)
    return { store, user }
  },
  computed: {
    // YYYY-MM-DD (Eastern) of the day being shown
    selectedDate() {
      return this.addDays(this.getEasternDate(), this.dayOffset)
    },
    dayName() {
      return { '-1': 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[this.dayOffset]
    },
    dayDateLabel() {
      const [y, m, d] = this.selectedDate.split('-').map(Number)
      return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    },
    displayedLeagues() {
      return (this.leagues || []).filter(l => (l.name || '').toLowerCase() !== 'personal')
    },
    // Games still needing a score today, plus the one being re-entered: shown as full cards
    pendingGames() {
      return this.userGames.filter(
        (g) => this.reenteringGame === g.gameid || !this.todayScoresByGame[String(g.gameid)]
      )
    },
    // Games with today's score saved: shown as compact chips
    doneGames() {
      return this.userGames.filter(
        (g) => this.reenteringGame !== g.gameid && this.todayScoresByGame[String(g.gameid)]
      )
    },
    todayScoresByGame() {
      const map = {}
      if (!this.todayScores || !Array.isArray(this.todayScores)) {
        return map
      }
      // Group scores by game_id, keeping the most recent one per game
      for (const s of this.todayScores) {
        const gameId = s.game_id || s.gameid
        if (!gameId) continue
        
        // Convert to string to ensure consistent key matching
        const gameIdKey = String(gameId)
        
        if (map[gameIdKey]) {
          // If we already have a score for this game, merge league info
          if (!map[gameIdKey].leagues) {
            map[gameIdKey].leagues = map[gameIdKey].league ? [map[gameIdKey].league] : []
          }
          if (s.league && !map[gameIdKey].leagues.some(l => l?.name === s.league?.name)) {
            map[gameIdKey].leagues.push(s.league)
          }
          // Keep the score from the most recent entry (or just keep the first one since they should be the same)
        } else {
          // First score for this game
          map[gameIdKey] = { 
            ...s, 
            leagues: s.league ? [s.league] : [],
            score: s.score
          }
        }
      }
      return map
    }
  },
  async created() {
    if (!this.store.user?.id) return
    await this.loadData()
  },
  mounted() {
    // Scores sent from the extension land while this tab is in the background:
    // refresh when the user comes back to it
    this._onVisible = () => {
      if (document.visibilityState === 'visible' && this.store.user?.id && !this.loading) {
        this.loadData({ silent: true })
      }
    }
    document.addEventListener('visibilitychange', this._onVisible)
  },
  beforeUnmount() {
    document.removeEventListener('visibilitychange', this._onVisible)
  },
  methods: {
    gameUrl(slug) {
      const url = GAME_URLS[slug] || null
      // The Geniusness extension reads this and types today's starting word into Wordle
      if (url && slug === 'wordle' && this.startingWord && this.dayOffset === 0) {
        return `${url}#geniusness-start=${encodeURIComponent(this.startingWord.toLowerCase())}`
      }
      return url
    },
    // silent: refresh in place (after saving a score) without swapping the page for placeholders
    async loadData({ silent = false } = {}) {
      if (!silent) this.loading = true
      const requestedDate = this.selectedDate
      try {
        const [leaguesRes, gamesRes, scoresRes, startingWordRes] = await Promise.all([
          axios.get('/api/league/my', { params: { userId: this.store.user.id } }),
          axios.get(`/api/user-games/${this.store.user.id}`),
          axios.get(`/api/scores/today/${this.store.user.id}`, { params: { date: this.selectedDate } }),
          // The starting word is optional: if it fails, still show the rest of the page
          axios.get('/api/league/starting-word/today').catch(() => ({ data: {} }))
        ])
        // The arrows were clicked again while this was loading: the newer request fills the page
        if (requestedDate !== this.selectedDate) return
        this.leagues = leaguesRes.data.leagues || []
        this.userGames = gamesRes.data.games || []
        this.todayScores = scoresRes.data.scores || []
        if (startingWordRes.data.word) {
          this.startingWord = startingWordRes.data.word
          this.startingWordLeague = startingWordRes.data.leagueName
        } else {
          this.startingWord = null
          this.startingWordLeague = null
        }
        this.initScoreForms()
        localStorage.setItem('home.gameCount', String(this.userGames.length || 1))
      } catch (err) {
        console.error(err)
      } finally {
        this.loading = false
      }
      // Standings are slow, so don't hold the score cards for them; the boards show placeholders
      this.loadStandings()
    },
    // Keeps forms that already exist, so a refresh doesn't wipe a half-entered score
    initScoreForms() {
      const forms = {}
      for (const game of this.userGames) {
        if (this.scoreForms?.[game.gameid]) {
          forms[game.gameid] = this.scoreForms[game.gameid]
          continue
        }
        // Load saved entry mode preference from localStorage
        const savedMode = localStorage.getItem(`entryMode_${game.gameid}`) || 'manual'
        const inputType = this.getInputType(game.slug)
        if (inputType === 'time') {
          forms[game.gameid] = { minutes: '', seconds: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'keyword') {
          forms[game.gameid] = { time: '', errors: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'spelling_bee') {
          forms[game.gameid] = { rank: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'connections') {
          forms[game.gameid] = { mistakes: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'wordle') {
          forms[game.gameid] = { guesses: '', entryMode: savedMode, shareText: '' }
        } else {
          forms[game.gameid] = { score: '', entryMode: savedMode, shareText: '' }
        }
      }
      this.scoreForms = forms
    },
    setEntryMode(gameId, mode) {
      if (this.reenteringGame === gameId) {
        this.reenterForm.entryMode = mode
      } else {
        this.scoreForms[gameId].entryMode = mode
      }
      // Save preference to localStorage
      localStorage.setItem(`entryMode_${gameId}`, mode)
    },
    getInputType(slug) {
      if (['crossword', 'mini-crossword', 'midi-crossword', 'pyramid-scheme'].includes(slug)) return 'time'
      if (slug === 'keyword') return 'keyword'
      if (slug === 'spelling-bee') return 'spelling_bee'
      if (slug === 'connections') return 'connections'
      if (slug === 'wordle') return 'wordle'
      return 'score'
    },
    hasParseOption(slug) {
      return !['crossword', 'keyword'].includes(slug)
    },
    // Current-period standings and today's games played, for all leagues in one request
    async loadStandings() {
      try {
        const res = await axios.get('/api/standings/my')
        this.leagueStandings = res.data.standings || {}
      } catch (err) {
        console.error(err)
        // Stop the loading placeholders
        this.leagueStandings = Object.fromEntries(
          this.displayedLeagues.map((l) => [l.leagueid, { overallStandings: [], players: [] }])
        )
      }
    },
    async submitScore(gameId) {
      const game = this.userGames.find(g => g.gameid === gameId)
      if (!game) return
      
      const form = this.scoreForms[gameId]
      const inputType = this.getInputType(game.slug)
      let scoreNum = null
      let details = null
      
      if (inputType === 'time') {
        const minutes = Number(form.minutes) || 0
        const seconds = Number(form.seconds) || 0
        if (minutes === 0 && seconds === 0) {
          alert('Please enter time')
          return
        }
        scoreNum = minutes * 60 + seconds
      } else if (inputType === 'keyword') {
        const time = Number(form.time) || 0
        const errors = Number(form.errors) || 0
        if (time === 0 && errors === 0) {
          alert('Please enter time or errors')
          return
        }
        scoreNum = time + (errors * 10)
        details = { time, errors }
      } else if (inputType === 'spelling_bee') {
        if (form.rank === '') {
          alert('Please select a rank')
          return
        }
        scoreNum = Number(form.rank)
      } else if (inputType === 'connections') {
        if (form.mistakes === '') {
          alert('Please select number of mistakes')
          return
        }
        scoreNum = Number(form.mistakes)
      } else if (inputType === 'wordle') {
        if (form.guesses === '') {
          alert('Please select number of guesses')
          return
        }
        scoreNum = Number(form.guesses)
      } else {
        if (form.score == null || form.score === '') {
          alert('Please enter a score')
          return
        }
        scoreNum = Number(form.score)
        if (isNaN(scoreNum)) {
          alert('Score must be a valid number')
          return
        }
      }
      
      try {
        await axios.post('/api/scores/daily', {
          user_id: this.store.user.id,
          game_id: gameId,
          date: this.selectedDate,
          score: scoreNum,
          details
        })
        // Reset form based on input type
        const savedMode = localStorage.getItem(`entryMode_${gameId}`) || 'manual'
        if (inputType === 'time') {
          this.scoreForms[gameId] = { minutes: '', seconds: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'keyword') {
          this.scoreForms[gameId] = { time: '', errors: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'spelling_bee') {
          this.scoreForms[gameId] = { rank: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'connections') {
          this.scoreForms[gameId] = { mistakes: '', entryMode: savedMode, shareText: '' }
        } else if (inputType === 'wordle') {
          this.scoreForms[gameId] = { guesses: '', entryMode: savedMode, shareText: '' }
        } else {
          this.scoreForms[gameId] = { score: '', entryMode: savedMode, shareText: '' }
        }
        await this.loadData({ silent: true })
      } catch (err) {
        console.error('Score save error:', err)
        alert(err.response?.data?.error || 'Failed to save score')
      }
    },
    async parseAndSave(gameId) {
      const form = this.scoreForms[gameId]
      if (!form.shareText) {
        alert('Please paste share text')
        return
      }
      try {
        const res = await axios.post('/api/share-parser/parse', {
          gameId,
          shareText: form.shareText
        })
        const score = res.data.score
        if (score == null || isNaN(score)) {
          alert('Could not extract score from share text')
          return
        }
        await axios.post('/api/scores/daily', {
          user_id: this.store.user.id,
          game_id: gameId,
          date: this.selectedDate,
          score: score,
          details: res.data.details || null
        })
        const savedMode = localStorage.getItem(`entryMode_${gameId}`) || 'manual'
        this.scoreForms[gameId] = { score: '', entryMode: savedMode, shareText: '' }
        await this.loadData({ silent: true })
      } catch (err) {
        console.error('Parse/save error:', err)
        alert(err.response?.data?.error || 'Failed to parse or save score')
      }
    },
    showReenter(gameId) {
      const game = this.userGames.find(g => g.gameid === gameId)
      if (!game) return
      
      const existing = this.todayScoresByGame[String(gameId)]
      const inputType = this.getInputType(game.slug)
      this.reenteringGame = gameId
      
      // Use the same entry mode as the original form
      const savedMode = localStorage.getItem(`entryMode_${gameId}`) || 'manual'
      
      if (inputType === 'time') {
        const totalSeconds = existing?.score || 0
        const minutes = Math.floor(totalSeconds / 60)
        const seconds = totalSeconds % 60
        this.reenterForm = { minutes: minutes || '', seconds: seconds || '', entryMode: savedMode, shareText: '' }
      } else if (inputType === 'keyword') {
        const total = existing?.score || 0
        // We can't reverse calculate time and errors from total, so just show empty
        this.reenterForm = { time: '', errors: '', entryMode: savedMode, shareText: '' }
      } else if (inputType === 'spelling_bee') {
        this.reenterForm = { rank: String(existing?.score || ''), entryMode: savedMode, shareText: '' }
      } else if (inputType === 'connections') {
        this.reenterForm = { mistakes: String(existing?.score || ''), entryMode: savedMode, shareText: '' }
      } else if (inputType === 'wordle') {
        this.reenterForm = { guesses: String(existing?.score || ''), entryMode: savedMode, shareText: '' }
      } else {
        this.reenterForm = { score: existing?.score || '', entryMode: savedMode, shareText: '' }
      }
    },
    cancelReenter() {
      this.reenteringGame = null
      this.reenterForm = { score: '', entryMode: 'manual', shareText: '' }
    },
    formatScore(score, slug) {
      const inputType = this.getInputType(slug)
      if (inputType === 'time') {
        const minutes = Math.floor(score / 60)
        const seconds = score % 60
        return `${minutes}:${String(seconds).padStart(2, '0')}`
      }
      return score
    },
    async updateScore(gameId) {
      const game = this.userGames.find(g => g.gameid === gameId)
      if (!game) return
      
      const inputType = this.getInputType(game.slug)
      let scoreNum = null
      let details = null
      
      if (this.reenterForm.entryMode === 'paste') {
        if (!this.reenterForm.shareText) {
          alert('Please paste share text')
          return
        }
        try {
          const res = await axios.post('/api/share-parser/parse', {
            gameId,
            shareText: this.reenterForm.shareText
          })
          scoreNum = res.data.score
          details = res.data.details || null
          if (scoreNum == null || isNaN(scoreNum)) {
            alert('Could not extract score from share text')
            return
          }
        } catch (err) {
          alert(err.response?.data?.error || 'Failed to parse share text')
          return
        }
      } else {
        if (inputType === 'time') {
          const minutes = Number(this.reenterForm.minutes) || 0
          const seconds = Number(this.reenterForm.seconds) || 0
          if (minutes === 0 && seconds === 0) {
            alert('Please enter time')
            return
          }
          scoreNum = minutes * 60 + seconds
        } else if (inputType === 'keyword') {
          const time = Number(this.reenterForm.time) || 0
          const errors = Number(this.reenterForm.errors) || 0
          if (time === 0 && errors === 0) {
            alert('Please enter time or errors')
            return
          }
          scoreNum = time + (errors * 10)
          details = { time, errors }
        } else if (inputType === 'spelling_bee') {
          if (this.reenterForm.rank === '') {
            alert('Please select a rank')
            return
          }
          scoreNum = Number(this.reenterForm.rank)
        } else if (inputType === 'connections') {
          if (this.reenterForm.mistakes === '') {
            alert('Please select number of mistakes')
            return
          }
          scoreNum = Number(this.reenterForm.mistakes)
        } else if (inputType === 'wordle') {
          if (this.reenterForm.guesses === '') {
            alert('Please select number of guesses')
            return
          }
          scoreNum = Number(this.reenterForm.guesses)
        } else {
          if (this.reenterForm.score == null || this.reenterForm.score === '') {
            alert('Please enter a score')
            return
          }
          scoreNum = Number(this.reenterForm.score)
          if (isNaN(scoreNum)) {
            alert('Score must be a valid number')
            return
          }
        }
      }
      try {
        await axios.post('/api/scores/daily', {
          user_id: this.store.user.id,
          game_id: gameId,
          date: this.selectedDate,
          score: scoreNum,
          details
        })
        this.cancelReenter()
        await this.loadData({ silent: true })
      } catch (err) {
        console.error('Score update error:', err)
        alert(err.response?.data?.error || 'Failed to update score')
      }
    },
    // Switch the cards to another day; half-entered forms belong to the old day, so start fresh
    changeDay(delta) {
      const next = Math.min(1, Math.max(-1, this.dayOffset + delta))
      if (next === this.dayOffset) return
      this.dayOffset = next
      this.cancelReenter()
      this.scoreForms = {}
      this.loadData({ silent: true })
    },
    // YYYY-MM-DD plus or minus whole days, without time-zone drift
    addDays(dateStr, days) {
      const [y, m, d] = dateStr.split('-').map(Number)
      const dt = new Date(Date.UTC(y, m - 1, d + days))
      return dt.toISOString().slice(0, 10)
    },
    // Helper function to get today's date in Eastern time zone
    getEasternDate() {
      const now = new Date();
      // Convert to Eastern time using Intl.DateTimeFormat
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      
      // 'en-CA' format gives us YYYY-MM-DD directly
      return formatter.format(now);
    },
    formatScoringInfo(info) {
      if (!info) return ''
      let result = ''
      // If it's already a string, return it
      if (typeof info === 'string') {
        result = info
      } else if (typeof info === 'object') {
        // If it's an object, try to format it nicely
        result = JSON.stringify(info, null, 2)
      } else {
        result = String(info)
      }
      // Remove "higher is better" and "lower is better" phrases (case insensitive)
      result = result.replace(/\s*\(?\s*(higher|lower)\s+is\s+better\s*\)?\s*/gi, '')
      result = result.replace(/\s*\(?\s*(higher|lower)\s+is\s+better\s*\)?\s*/gi, '') // Run twice to catch variations
      // Clean up any double spaces or trailing/leading punctuation
      result = result.replace(/\s{2,}/g, ' ').trim()
      result = result.replace(/^[.,;:\s]+|[.,;:\s]+$/g, '')
      return result
    }
  }
}
</script>

<style scoped>
.home-page {
  max-width: 1200px;
  margin: 0 auto;
}
.main-content {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  margin: 0;
  padding: 0;
}
.title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  margin-bottom: 1rem;
}
.page-title {
  font-size: 1.5rem;
  margin: 0;
}
.day-nav {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.day-arrow {
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 1px solid #c8d6cc;
  border-radius: 50%;
  background: #fff;
  color: #2d5a3d;
  font-size: 1.25rem;
  line-height: 1;
  cursor: pointer;
}
.day-arrow:hover:not(:disabled) {
  background: #eef4f0;
}
.day-arrow:disabled {
  opacity: 0.35;
  cursor: default;
}
.day-label {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 6.5rem;
  line-height: 1.2;
  font-size: 0.9rem;
}
.day-label.not-today strong {
  color: #b5651d;
}
.day-date {
  font-size: 0.75rem;
  color: #666;
}
.starting-word {
  font-size: 0.8rem;
  color: #2d5a3d;
  background: #e8f0ea;
  padding: 0.1rem 0.5rem;
  border-radius: 4px;
  white-space: nowrap;
}
.starting-word strong {
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.daily-scores {
  margin-bottom: 2rem;
}
.btn {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid #4a7c59;
  background: white;
  color: #2d5a3d;
  cursor: pointer;
  font-size: 0.9rem;
}
.btn:hover {
  background: #f0f8f0;
}
.score-entries {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1rem;
  align-items: start;
  justify-items: start;
  width: 100%;
  max-width: 100%;
  margin: 0;
  padding: 0;
}

@media (max-width: 1100px) {
  .score-entries {
    grid-template-columns: repeat(3, 1fr);
  }
}

@media (max-width: 850px) {
  .score-entries {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 560px) {
  .score-entries {
    grid-template-columns: 1fr;
  }
}
.score-entry {
  padding: 1rem;
  border: 1px solid #4a7c59;
  border-left-width: 4px;
  border-radius: 8px;
  background: white;
  box-sizing: border-box;
  overflow: visible;
  position: relative;
  width: 100%;
  max-width: 100%;
  height: 160px;
  max-height: 160px;
  min-height: 160px;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}
.entry-form .input-row,
.entry-form .paste-row {
  margin-right: 0;
  padding-right: 0;
}
.game-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  flex-shrink: 0;
  position: relative;
  overflow: visible;
  z-index: 10002;
}
.game-header label {
  display: flex;
  align-items: center;
}
.entry-form {
  display: flex;
  flex-direction: column;
  height: calc(160px - 2rem - 0.75rem);
  min-height: calc(160px - 2rem - 0.75rem);
  max-height: calc(160px - 2rem - 0.75rem);
  gap: 0;
  overflow: visible;
  flex-shrink: 0;
  width: 100%;
  max-width: 100%;
  min-width: 0;
}
.entry-form > .entry-mode-toggle {
  margin-bottom: 0.5rem;
  height: 24px;
  min-height: 24px;
  max-height: 24px;
  flex-shrink: 0;
}
.entry-form > .input-row,
.entry-form > .paste-row {
  margin: 0 !important;
  padding: 0 !important;
  position: relative;
  top: 0;
  left: 0;
  height: 36px;
  min-height: 36px;
  max-height: 36px;
  flex-shrink: 0;
}
.entry-form:not(:has(.entry-mode-toggle)) > .input-row:has(.time-inputs) {
  margin: 2rem 0 0 0 !important;
}
.entry-form label {
  font-weight: 500;
  color: #2d5a3d;
  margin: 0;
}
.info-tooltip {
  position: relative;
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  flex-shrink: 0;
  z-index: 10001;
  overflow: visible;
}
.info-icon {
  cursor: help;
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #e0e0e0;
  color: #666;
  font-size: 0.75rem;
  font-weight: bold;
  font-style: normal;
  opacity: 0.7;
}
.info-icon:hover {
  opacity: 1;
  background: #d0d0d0;
}
.tooltip-content {
  visibility: hidden;
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  background: #2d5a3d;
  color: white;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  font-size: 0.75rem;
  white-space: normal;
  width: max-content;
  max-width: 300px;
  min-width: 50px;
  z-index: 10000;
  pointer-events: none;
  box-shadow: 0 2px 8px rgba(0,0,0,0.2);
  line-height: 1.4;
  word-wrap: break-word;
}
.tooltip-content::after {
  content: '';
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  border: 6px solid transparent;
  border-top-color: #2d5a3d;
}
.info-tooltip:hover .tooltip-content {
  visibility: visible;
}
.entry-mode-toggle {
  display: flex;
  gap: 0;
  margin-bottom: 0.5rem;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  overflow: hidden;
  align-items: stretch;
  flex-shrink: 0;
  padding: 0;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}
.entry-mode-toggle button {
  flex: 1;
  padding: 0.25rem 0.5rem;
  border: none;
  background: white;
  color: #2d5a3d;
  cursor: pointer;
  font-size: 0.75rem;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  min-height: 100%;
  border-radius: 0;
  box-sizing: border-box;
  position: relative;
}
.entry-mode-toggle button:first-child {
  border-radius: 4px 0 0 4px;
}
.entry-mode-toggle button:last-child {
  border-radius: 0 4px 4px 0;
}
.entry-mode-toggle button.active {
  background: #2d5a3d;
  color: white;
  border-radius: 0;
  margin: -1px 0;
  height: calc(100% + 2px);
  min-height: calc(100% + 2px);
}
.entry-mode-toggle button.active:first-child {
  border-radius: 4px 0 0 4px;
  margin-left: -1px;
  margin-right: 0;
}
.entry-mode-toggle button.active:last-child {
  border-radius: 0 4px 4px 0;
  margin-right: -1px;
  margin-left: 0;
}
.entry-mode-toggle button:hover:not(.active) {
  background: #f0f8f0;
}
.paste-row {
  display: flex;
  flex-direction: row;
  gap: 0.5rem;
  align-items: center;
  width: 100%;
  height: 36px;
  max-height: 36px;
  min-height: 36px;
  margin: 0;
  padding: 0;
  position: relative;
  flex-shrink: 0;
}
.paste-row textarea,
.paste-textarea {
  padding: 0.4rem 0.5rem !important;
  border: 1px solid #4a7c59 !important;
  border-radius: 4px !important;
  font-family: inherit !important;
  font-size: 0.9rem !important;
  resize: none !important;
  height: 36px !important;
  min-height: 36px !important;
  max-height: 36px !important;
  line-height: 1.4 !important;
  overflow: hidden !important;
  box-sizing: border-box !important;
  flex: 1 1 0;
  min-width: 0;
  max-width: 100%;
  width: 0;
  margin: 0 !important;
  display: block;
  color: #2d5a3d !important;
  flex-shrink: 1;
  vertical-align: middle !important;
}
.paste-row button {
  flex-shrink: 0;
  height: 36px;
  padding: 0.4rem 1rem;
  font-size: 0.9rem;
  background: #2d5a3d;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  box-sizing: border-box;
}
.paste-row button:hover {
  background: #1e3d28;
}
.paste-row button:disabled {
  background: #ccc;
  cursor: not-allowed;
}
.input-row,
.paste-row {
  display: flex;
  flex-direction: row;
  gap: 0.5rem;
  align-items: center;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 36px;
  max-height: 36px;
  min-height: 36px;
  margin: 0;
  padding: 0;
  position: relative;
  flex-shrink: 0;
  box-sizing: border-box;
}
.input-row:has(.time-inputs) {
  gap: 0.25rem;
}
.input-row > button,
.paste-row > button {
  flex-shrink: 0;
  margin-left: auto;
}
.input-row .keyword-inputs {
  flex-direction: column;
  height: auto;
  min-height: auto;
  max-height: none;
  align-items: stretch;
}
.input-row:has(.keyword-inputs) {
  height: auto;
  min-height: auto;
  max-height: none;
  align-items: flex-start;
}
.input-row:has(.keyword-inputs) > button {
  align-self: center;
  margin-left: auto;
  margin-top: 0;
}
.input-row input:not(.time-input),
.input-row .keyword-inputs,
.input-row select {
  flex: 1;
  min-width: 0;
}
.input-row .time-inputs {
  flex: 0 0 auto;
  min-width: 0;
}
.time-inputs {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}
.time-input {
  width: 60px;
  padding: 0.4rem 0.5rem;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  font-size: 0.9rem;
  line-height: 1.4;
  height: 36px;
  min-height: 36px;
  max-height: 36px;
  box-sizing: border-box;
  font-family: inherit;
}
.keyword-inputs {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  width: 100%;
}
.keyword-inputs input {
  width: 100%;
  padding: 0.4rem 0.5rem;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  font-size: 0.9rem;
  line-height: 1.4;
  height: 36px;
  min-height: 36px;
  max-height: 36px;
  box-sizing: border-box;
  font-family: inherit;
}
.spelling-bee-select,
.connections-select,
.wordle-select {
  padding: 0.4rem 0.5rem;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  background: white;
  color: #2d5a3d;
  font-size: 0.9rem;
  line-height: 1.4;
  height: 36px;
  box-sizing: border-box;
  font-family: inherit;
  min-width: 0;
  flex: 1;
}
.input-row input:not(.time-input) {
  padding: 0.4rem 0.5rem;
  flex: 1;
  min-width: 0;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  font-size: 0.9rem;
  line-height: 1.4;
  height: 36px;
  box-sizing: border-box;
  font-family: inherit;
}
.input-row input.no-spinner::-webkit-inner-spin-button,
.input-row input.no-spinner::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.input-row input.no-spinner {
  -moz-appearance: textfield;
}
.input-row button {
  padding: 0.4rem 1rem;
  background: #2d5a3d;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  height: 36px;
  font-size: 0.9rem;
  box-sizing: border-box;
  flex-shrink: 0;
  white-space: nowrap;
}
.input-row button:hover {
  background: #1e3d28;
}
.input-row button:disabled {
  background: #ccc;
  cursor: not-allowed;
}
.hint-small {
  font-size: 0.85rem;
  color: #666;
  margin-top: 0.5rem;
  margin-bottom: 0;
}
.current-score-display {
  display: flex !important;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e0e0e0;
  font-size: 0.9rem;
  visibility: visible !important;
  opacity: 1 !important;
  flex-shrink: 0;
  height: auto;
  min-height: 0;
  max-height: none;
}
.current-score-display .score-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  justify-content: space-between;
}
.current-score-display .score-label {
  font-weight: 500;
  color: #666;
}
.current-score-display .score-value {
  font-size: 1.1rem;
  font-weight: bold;
}
.reenter-btn-small {
  padding: 0.25rem 0.75rem;
  font-size: 0.85rem;
  background: #f0f8f0;
  color: #2d5a3d;
  border: 1px solid #4a7c59;
  border-radius: 4px;
  cursor: pointer;
  margin-left: auto;
  flex-shrink: 0;
}
.reenter-btn-small:hover {
  background: #e0f0e0;
}
.cancel-btn-top {
  width: 20px;
  height: 20px;
  padding: 0;
  margin: 0 0 0 auto;
  border: none;
  background: transparent;
  color: #666;
  font-size: 1.2rem;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 2px;
  flex-shrink: 0;
  z-index: 10;
}
.cancel-btn-top:hover {
  background: #f0f0f0;
  color: #333;
}
.game-link {
  margin-left: auto;
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: #888;
  border-radius: 3px;
  text-decoration: none;
}
.cancel-btn-top + .game-link {
  margin-left: 0;
}
.game-link:hover,
.game-link:focus-visible {
  background: #f0f0f0;
  color: #2d5a3d;
}
/* Games already scored today */
.done-games {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 1rem;
  width: 100%;
}
.done-label {
  font-size: 0.8rem;
  font-weight: 600;
  color: #666;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  margin-right: 0.25rem;
}
.done-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.3rem 0.4rem 0.3rem 0.65rem;
  background: white;
  border: 1px solid #dfe8e1;
  border-left: 4px solid #4a7c59;
  border-radius: 6px;
  font-size: 0.85rem;
}
.done-name {
  color: #2d5a3d;
  font-weight: 500;
}
.done-score {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.done-edit {
  border: none;
  background: transparent;
  color: #888;
  cursor: pointer;
  padding: 0.1rem 0.3rem;
  border-radius: 4px;
  font-size: 0.9rem;
  line-height: 1;
}
.done-edit:hover {
  background: #f0f8f0;
  color: #2d5a3d;
}

/* League scoreboards */
.home-leagues {
  width: 100%;
}
.home-leagues-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 1rem;
}
.home-leagues-header h2 {
  margin: 0;
  color: #2d5a3d;
  font-size: 1.25rem;
}
.home-leagues-list {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.empty-leagues {
  color: #666;
}
.btn-link {
  color: #2d5a3d;
  text-decoration: underline;
  font-size: 0.9rem;
}
.loading,
.empty {
  color: #666;
  margin: 2rem 0;
}

/* Loading placeholders */
.skeleton-card {
  border-left-color: #dfe8e1;
  border-color: #dfe8e1;
  gap: 1rem;
}
.skeleton-league {
  padding: 1.25rem 1.5rem;
  background: white;
  border: 1px solid #dfe8e1;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.skeleton-line {
  display: block;
  border-radius: 4px;
  background: linear-gradient(90deg, #edf2ee 25%, #f6f9f7 50%, #edf2ee 75%);
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.4s ease-in-out infinite;
}
.skeleton-title { height: 1rem; width: 45%; }
.skeleton-input { height: 2.25rem; width: 85%; }
.skeleton-short { height: 0.75rem; width: 70%; }
@keyframes skeleton-shimmer {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton-line { animation: none; }
}
</style>
