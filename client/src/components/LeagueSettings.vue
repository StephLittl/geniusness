<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="open" class="drawer-backdrop" @mousedown.self="close">
        <aside
          ref="panel"
          class="drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="league-settings-title"
          tabindex="-1"
          @keydown.esc="close"
        >
          <header class="drawer-header">
            <h2 id="league-settings-title">League settings</h2>
            <button type="button" class="icon-btn" aria-label="Close settings" @click="close">✕</button>
          </header>

          <p v-if="loading" class="muted">Loading…</p>
          <p v-else-if="loadError" class="error">{{ loadError }}</p>

          <form v-else class="drawer-body" @submit.prevent="save">
            <section class="group">
              <label class="label" for="ls-name">Name</label>
              <input id="ls-name" v-model="form.name" class="input" required />
            </section>

            <section class="group">
              <h3 class="group-title">Length of competition</h3>
              <div class="segmented" role="radiogroup" aria-label="Competition type">
                <label v-for="opt in typeOptions" :key="opt.value" :class="{ active: form.leagueType === opt.value }">
                  <input v-model="form.leagueType" type="radio" name="ls-type" :value="opt.value" />
                  {{ opt.label }}
                </label>
              </div>
              <p class="hint">{{ typeHint }}</p>

              <div v-if="form.leagueType === 'periodic'" class="row">
                <div class="field">
                  <label class="label" for="ls-period">Resets</label>
                  <select id="ls-period" v-model="form.resetPeriod" class="input">
                    <option value="weekly">Weekly (Sun–Sat)</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div v-if="form.resetPeriod === 'custom'" class="field">
                  <label class="label" for="ls-days">Every (days)</label>
                  <input id="ls-days" v-model.number="form.customPeriodDays" type="number" min="1" class="input" />
                </div>
              </div>

              <div class="row">
                <div class="field">
                  <label class="label" for="ls-start">Starts</label>
                  <input id="ls-start" v-model="form.startDate" type="date" class="input" :required="form.leagueType === 'dated'" />
                </div>
                <div v-if="form.leagueType === 'dated'" class="field">
                  <label class="label" for="ls-end">Ends</label>
                  <input id="ls-end" v-model="form.endDate" type="date" class="input" :min="form.startDate" required />
                </div>
              </div>
            </section>

            <section class="group">
              <h3 class="group-title">Games</h3>
              <p class="hint">Drag to set the order they appear on the boards.</p>
              <ol class="game-list">
                <li
                  v-for="(game, i) in form.games"
                  :key="game.gameid"
                  class="game-item"
                  :class="{ dragging: dragIndex === i }"
                  draggable="true"
                  @dragstart="onDragStart(i, $event)"
                  @dragover.prevent="onDragOver(i)"
                  @drop.prevent
                  @dragend="dragIndex = null"
                >
                  <span class="handle" aria-hidden="true">⋮⋮</span>
                  <span class="swatch" :style="{ background: game.color || '#ccc' }"></span>
                  <span class="game-name">{{ game.name }}</span>
                  <span v-if="isNew(game)" class="tag">new</span>
                  <span class="item-actions">
                    <button type="button" class="icon-btn small" :disabled="i === 0" :aria-label="`Move ${game.name} up`" @click="move(i, -1)">↑</button>
                    <button type="button" class="icon-btn small" :disabled="i === form.games.length - 1" :aria-label="`Move ${game.name} down`" @click="move(i, 1)">↓</button>
                    <button type="button" class="icon-btn small danger" :disabled="form.games.length === 1" :aria-label="`Remove ${game.name}`" @click="removeGame(i)">✕</button>
                  </span>
                </li>
              </ol>
              <div v-if="addableGames.length" class="add-row">
                <select v-model="gameToAdd" class="input" aria-label="Game to add">
                  <option value="">Add a game…</option>
                  <option v-for="g in addableGames" :key="g.gameid" :value="g.gameid">{{ g.name }}</option>
                </select>
                <button type="button" class="btn" :disabled="!gameToAdd" @click="addGame">Add</button>
              </div>
              <p v-if="gameChangeNote" class="hint">{{ gameChangeNote }}</p>
            </section>

            <section class="group">
              <h3 class="group-title">Handicaps</h3>
              <p class="hint">
                A player's score is multiplied on the days you fill in. Below 1 helps on timed games
                (0.5 halves a time); above 1 helps on points games. Blank days count as 1.
              </p>
              <ul class="handicap-list">
                <template v-for="(h, i) in orderedHandicaps" :key="h.key">
                <li v-if="h.past && (i === 0 || !orderedHandicaps[i - 1].past)" class="past-label">Past</li>
                <li v-if="h.past && !h.expanded" class="handicap-item past-summary">
                  <span class="past-text">
                    <strong>{{ playerLabel(h.userId) }}</strong> · {{ gameLabel(h.gameId) }}
                    <span class="past-dates">{{ formatShortDate(h.startDate) }} – {{ formatShortDate(h.endDate) }}</span>
                  </span>
                  <button type="button" class="icon-btn small" :aria-label="`Edit past handicap for ${playerLabel(h.userId)}`" @click="h.expanded = true">Edit</button>
                </li>
                <li v-else class="handicap-item" :class="{ 'is-past': h.past }">
                  <div class="row tight">
                    <div class="field">
                      <label class="label" :for="`hc-user-${h.key}`">Player</label>
                      <select :id="`hc-user-${h.key}`" v-model="h.userId" class="input" required>
                        <option value="" disabled>Choose…</option>
                        <option v-for="p in handicapPlayers(h)" :key="p.user_id" :value="p.user_id">{{ p.label }}</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="label" :for="`hc-game-${h.key}`">Game</label>
                      <select :id="`hc-game-${h.key}`" v-model="h.gameId" class="input" required>
                        <option value="" disabled>Choose…</option>
                        <option v-for="g in handicapGames(h)" :key="g.gameid" :value="g.gameid">{{ g.name }}</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      class="icon-btn small danger remove-handicap"
                      aria-label="Remove handicap"
                      @click="removeHandicap(h)"
                    >✕</button>
                  </div>
                  <fieldset class="days">
                    <legend class="label">Multiplier by day</legend>
                    <div class="day-grid">
                      <label v-for="(d, di) in dayLabels" :key="di" class="day">
                        <span>{{ d }}</span>
                        <input
                          v-model="h.days[di]"
                          type="number"
                          step="0.05"
                          min="0.05"
                          class="input day-input"
                          placeholder="1"
                          :aria-label="`${d} multiplier`"
                        />
                      </label>
                    </div>
                  </fieldset>
                  <div class="row tight">
                    <div class="field">
                      <label class="label" :for="`hc-start-${h.key}`">From</label>
                      <input :id="`hc-start-${h.key}`" v-model="h.startDate" type="date" class="input" required />
                    </div>
                    <div class="field">
                      <label class="label" :for="`hc-end-${h.key}`">Until <span class="optional">(optional)</span></label>
                      <input :id="`hc-end-${h.key}`" v-model="h.endDate" type="date" class="input" :min="h.startDate" />
                    </div>
                  </div>
                  <button v-if="h.past" type="button" class="btn-link" @click="h.expanded = false">Collapse</button>
                </li>
                </template>
              </ul>
              <p v-if="!form.handicaps.length" class="hint">No handicaps.</p>
              <button type="button" class="btn add-handicap" @click="addHandicap">+ Add handicap</button>
            </section>

            <p v-if="saveError" class="error">{{ saveError }}</p>

            <footer class="drawer-footer">
              <button type="button" class="btn" @click="close">Cancel</button>
              <button type="submit" class="btn primary" :disabled="saving || !dirty">
                {{ saving ? 'Saving…' : 'Save' }}
              </button>
            </footer>
          </form>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<script>
import axios from 'axios'

const TYPE_HINTS = {
  tracking: 'Scores are tracked with no winners or resets.',
  periodic: 'Standings reset on a schedule; the board shows the current period.',
  dated: 'A one-time competition between two dates.'
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function todayLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// A handicap as the form edits it: days[i] is the multiplier text for weekday i ('' = none)
function handicapToForm(h, key) {
  const mults = h.day_multipliers || {}
  return {
    key,
    id: h.id,
    userId: h.user_id,
    gameId: h.game_id,
    startDate: (h.start_date || '').slice(0, 10),
    endDate: (h.end_date || '').slice(0, 10),
    days: DAY_LABELS.map((_, i) => (mults[i] != null ? String(mults[i]) : ''))
  }
}

// Comparable form of a handicap, for telling whether the list changed
function handicapSignature(h) {
  const days = h.days.map((v) => (v === '' || v == null ? '' : String(Number(v))))
  return [h.id || '', h.userId, h.gameId, h.startDate, h.endDate || '', ...days].join('|')
}

// Slide-in panel for one league's settings: name, competition length, and which
// games it has, in board order. Emits 'close', and 'saved' after changes are stored.
export default {
  name: 'LeagueSettings',
  props: {
    leagueId: { type: String, default: null },
    open: { type: Boolean, default: false }
  },
  emits: ['close', 'saved'],
  data() {
    return {
      loading: false,
      loadError: '',
      saving: false,
      saveError: '',
      allGames: [],
      original: null, // snapshot of form as loaded, to tell what changed
      form: null,
      gameToAdd: '',
      dragIndex: null,
      players: [],
      dayLabels: DAY_LABELS,
      nextHandicapKey: 0,
      typeOptions: [
        { value: 'tracking', label: 'Ongoing' },
        { value: 'periodic', label: 'Repeating' },
        { value: 'dated', label: 'Fixed dates' }
      ]
    }
  },
  computed: {
    typeHint() {
      return TYPE_HINTS[this.form?.leagueType] || ''
    },
    addableGames() {
      if (!this.form) return []
      const inLeague = new Set(this.form.games.map((g) => g.gameid))
      return this.allGames.filter((g) => !inLeague.has(g.gameid)).sort((a, b) => a.name.localeCompare(b.name))
    },
    settingsDirty() {
      if (!this.form || !this.original) return false
      const keys = ['name', 'leagueType', 'resetPeriod', 'customPeriodDays', 'startDate', 'endDate']
      return keys.some((k) => this.form[k] !== this.original[k])
    },
    gamesDirty() {
      if (!this.form || !this.original) return false
      return this.form.games.map((g) => g.gameid).join() !== this.original.games.map((g) => g.gameid).join()
    },
    // Current handicaps first, then past ones (shown collapsed)
    orderedHandicaps() {
      if (!this.form) return []
      const list = this.form.handicaps
      return [...list.filter((h) => !h.past), ...list.filter((h) => h.past)]
    },
    handicapsDirty() {
      if (!this.form || !this.original) return false
      return this.form.handicaps.map(handicapSignature).join() !== this.original.handicaps.map(handicapSignature).join()
    },
    dirty() {
      return this.settingsDirty || this.gamesDirty || this.handicapsDirty
    },
    gameChangeNote() {
      if (!this.original || !this.form) return ''
      const before = new Set(this.original.games.map((g) => g.gameid))
      const after = new Set(this.form.games.map((g) => g.gameid))
      const added = [...after].filter((id) => !before.has(id)).length
      const removed = [...before].filter((id) => !after.has(id)).length
      if (!added && !removed) return ''
      return 'Added games count from today; removed games stop counting after today. Past scores are kept.'
    }
  },
  watch: {
    open: {
      immediate: true,
      handler(isOpen) {
        if (isOpen && this.leagueId) this.load()
      }
    }
  },
  methods: {
    async load() {
      this.loading = true
      this.loadError = ''
      this.saveError = ''
      this.gameToAdd = ''
      try {
        const [leagueRes, gamesRes, handicapsRes] = await Promise.all([
          axios.get(`/api/league/${this.leagueId}`),
          axios.get('/api/league/games'),
          axios.get(`/api/league/${this.leagueId}/handicaps`)
        ])
        const l = leagueRes.data
        this.allGames = gamesRes.data.games || []
        this.players = l.players || []
        // past: ended before today, decided once at load so editing dates doesn't move a row
        const today = todayLocal()
        const handicaps = (handicapsRes.data.handicaps || []).map((h) => {
          const f = handicapToForm(h, this.nextHandicapKey++)
          return { ...f, past: !!f.endDate && f.endDate < today, expanded: false }
        })
        const form = {
          name: l.name || '',
          leagueType: l.league_type || 'tracking',
          resetPeriod: l.reset_period || 'monthly',
          customPeriodDays: l.custom_period_days || 14,
          startDate: (l.start_date || '').slice(0, 10),
          endDate: (l.end_date || '').slice(0, 10),
          games: l.currentGames || l.games || []
        }
        const copyHandicaps = () => handicaps.map((h) => ({ ...h, days: [...h.days] }))
        this.original = { ...form, games: [...form.games], handicaps: copyHandicaps() }
        this.form = { ...form, games: [...form.games], handicaps: copyHandicaps() }
      } catch (err) {
        this.loadError = err.response?.data?.error || 'Could not load this league.'
      } finally {
        this.loading = false
        this.$nextTick(() => this.$refs.panel?.focus())
      }
    },
    close() {
      if (this.saving) return
      this.$emit('close')
    },
    isNew(game) {
      return !this.original.games.some((g) => g.gameid === game.gameid)
    },
    move(i, delta) {
      const games = this.form.games
      const j = i + delta
      if (j < 0 || j >= games.length) return
      ;[games[i], games[j]] = [games[j], games[i]]
    },
    removeGame(i) {
      if (this.form.games.length > 1) this.form.games.splice(i, 1)
    },
    addGame() {
      const game = this.allGames.find((g) => g.gameid === this.gameToAdd)
      if (game) this.form.games.push(game)
      this.gameToAdd = ''
    },
    removeHandicap(h) {
      const i = this.form.handicaps.indexOf(h)
      if (i !== -1) this.form.handicaps.splice(i, 1)
    },
    playerLabel(userId) {
      const p = this.players.find((x) => x.user_id === userId)
      return p ? p.username || p.email || 'Player' : 'Former member'
    },
    gameLabel(gameId) {
      return this.allGames.find((g) => g.gameid === gameId)?.name || 'Removed game'
    },
    formatShortDate(d) {
      if (!d) return ''
      const [y, m, day] = d.split('-').map(Number)
      return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    },
    // League members, plus the handicap's own player if they have since left
    handicapPlayers(h) {
      const list = this.players.map((p) => ({ user_id: p.user_id, label: p.username || p.email || 'Player' }))
      if (h.userId && !list.some((p) => p.user_id === h.userId)) {
        list.push({ user_id: h.userId, label: 'Former member' })
      }
      return list
    },
    // The league's games, plus the handicap's own game if it has been removed
    handicapGames(h) {
      const list = [...this.form.games]
      if (h.gameId && !list.some((g) => g.gameid === h.gameId)) {
        const g = this.allGames.find((x) => x.gameid === h.gameId)
        list.push(g || { gameid: h.gameId, name: 'Removed game' })
      }
      return list
    },
    addHandicap() {
      this.form.handicaps.push({
        key: this.nextHandicapKey++,
        id: null,
        userId: '',
        gameId: this.form.games.length === 1 ? this.form.games[0].gameid : '',
        startDate: todayLocal(),
        endDate: '',
        days: DAY_LABELS.map(() => '')
      })
    },
    onDragStart(i, event) {
      this.dragIndex = i
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(i)) // Firefox won't start a drag without data
    },
    // Move the dragged item as it passes over others, so the list shows the result live
    onDragOver(i) {
      if (this.dragIndex === null || this.dragIndex === i) return
      const [item] = this.form.games.splice(this.dragIndex, 1)
      this.form.games.splice(i, 0, item)
      this.dragIndex = i
    },
    async save() {
      this.saving = true
      this.saveError = ''
      try {
        if (this.settingsDirty) {
          const f = this.form
          await axios.patch(`/api/league/${this.leagueId}`, {
            name: f.name,
            leagueType: f.leagueType,
            resetPeriod: f.leagueType === 'periodic' ? f.resetPeriod : null,
            customPeriodDays: f.leagueType === 'periodic' && f.resetPeriod === 'custom' ? f.customPeriodDays : null,
            startDate: f.startDate || null,
            endDate: f.leagueType === 'dated' ? f.endDate : null
          })
        }
        if (this.gamesDirty) {
          await axios.put(`/api/league/${this.leagueId}/games`, {
            gameIds: this.form.games.map((g) => g.gameid)
          })
        }
        if (this.handicapsDirty) {
          await axios.put(`/api/league/${this.leagueId}/handicaps`, {
            handicaps: this.form.handicaps.map((h) => ({
              id: h.id || undefined,
              userId: h.userId,
              gameId: h.gameId,
              startDate: h.startDate,
              endDate: h.endDate || null,
              dayMultipliers: Object.fromEntries(
                h.days.map((v, i) => [i, v === '' || v == null ? null : Number(v)]).filter(([, v]) => v != null)
              )
            }))
          })
        }
        this.saving = false
        this.$emit('saved')
        this.$emit('close')
      } catch (err) {
        this.saveError = err.response?.data?.error || 'Could not save. Try again.'
        this.saving = false
      }
    }
  }
}
</script>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(20, 35, 25, 0.35);
  z-index: 200;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: min(420px, 100vw);
  height: 100%;
  background: white;
  box-shadow: -4px 0 24px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  outline: none;
  text-align: left;
}
.drawer-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1.25rem 1.5rem 0.75rem;
  border-bottom: 1px solid #dfe8e1;
  position: sticky;
  top: 0;
  background: white;
  z-index: 1;
}
.drawer-header h2 {
  margin: 0;
  font-size: 1.2rem;
  color: #2d5a3d;
}
.drawer-body {
  padding: 1rem 1.5rem 0;
  display: flex;
  flex-direction: column;
  flex: 1;
}
.group {
  margin-bottom: 1.5rem;
}
.group-title {
  margin: 0 0 0.5rem;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #666;
}
.label {
  display: block;
  font-size: 0.85rem;
  font-weight: 500;
  color: #333;
  margin-bottom: 0.25rem;
}
.input {
  width: 100%;
  padding: 0.45rem 0.6rem;
  border: 1px solid #b9cbbf;
  border-radius: 6px;
  font: inherit;
  font-size: 0.9rem;
  background: white;
}
.input:focus {
  outline: 2px solid #4a7c59;
  outline-offset: -1px;
}
.row {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.75rem;
}
.field {
  flex: 1;
  min-width: 0;
}
.hint {
  margin: 0.4rem 0 0;
  font-size: 0.8rem;
  color: #777;
}
.muted {
  padding: 1.5rem;
  color: #666;
}
.error {
  color: #c00;
  font-size: 0.85rem;
  padding: 0 1.5rem;
}
.drawer-body .error {
  padding: 0;
}
.segmented {
  display: flex;
  border: 1px solid #4a7c59;
  border-radius: 6px;
  overflow: hidden;
}
.segmented label {
  position: relative;
  flex: 1;
  text-align: center;
  padding: 0.45rem 0.25rem;
  font-size: 0.85rem;
  color: #2d5a3d;
  cursor: pointer;
  border-left: 1px solid #4a7c59;
}
.segmented label:first-child {
  border-left: none;
}
.segmented label.active {
  background: #2d5a3d;
  color: white;
}
.segmented label:focus-within {
  outline: 2px solid #4a7c59;
  outline-offset: -3px;
}
.segmented input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.game-list {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}
.game-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.5rem;
  border: 1px solid #dfe8e1;
  border-radius: 6px;
  background: #fafcfb;
  cursor: grab;
  user-select: none;
}
.game-item.dragging {
  opacity: 0.5;
  border-style: dashed;
  border-color: #4a7c59;
}
.handle {
  color: #9aa9a0;
  font-size: 0.8rem;
  letter-spacing: -2px;
}
.swatch {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 2px;
  flex-shrink: 0;
}
.game-name {
  flex: 1;
  font-size: 0.9rem;
  color: #333;
}
.tag {
  font-size: 0.65rem;
  text-transform: uppercase;
  color: #2d7a3d;
  background: #e8f5e9;
  padding: 0.1rem 0.35rem;
  border-radius: 3px;
}
.item-actions {
  display: flex;
  gap: 0.15rem;
}
.add-row {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.6rem;
}
.handicap-list {
  list-style: none;
  margin: 0.5rem 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}
.handicap-item {
  border: 1px solid #dfe8e1;
  border-radius: 6px;
  background: #fafcfb;
  padding: 0.25rem 0.6rem 0.6rem;
}
.row.tight {
  margin-top: 0.5rem;
  gap: 0.5rem;
  align-items: flex-end;
}
.remove-handicap {
  align-self: flex-start;
  margin-top: 1.2rem;
}
.days {
  border: none;
  margin: 0.6rem 0 0;
  padding: 0;
}
.day-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.25rem;
}
.day {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 0.7rem;
  color: #666;
  gap: 0.15rem;
}
.day-input {
  padding: 0.3rem 0.15rem;
  text-align: center;
  font-size: 0.8rem;
  -moz-appearance: textfield;
}
.day-input::-webkit-outer-spin-button,
.day-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.optional {
  font-weight: normal;
  color: #888;
}
.past-label {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #888;
  margin-top: 0.4rem;
}
.past-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.4rem 0.6rem;
  background: #f4f6f5;
  color: #666;
  font-size: 0.85rem;
}
.past-summary strong {
  color: #444;
  font-weight: 500;
}
.past-dates {
  display: block;
  font-size: 0.75rem;
  color: #888;
}
.handicap-item.is-past {
  background: #f4f6f5;
}
.btn-link {
  margin-top: 0.5rem;
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  font-size: 0.8rem;
  color: #4a7c59;
  cursor: pointer;
  text-decoration: underline;
}
.add-handicap {
  margin-top: 0.6rem;
}
.icon-btn {
  border: none;
  background: none;
  cursor: pointer;
  color: #555;
  font-size: 1rem;
  padding: 0.25rem 0.4rem;
  border-radius: 4px;
  line-height: 1;
}
.icon-btn:hover:not(:disabled) {
  background: #eef4f0;
}
.icon-btn.small {
  font-size: 0.8rem;
}
.icon-btn.danger:hover:not(:disabled) {
  color: #c00;
  background: #fdecec;
}
.icon-btn:disabled {
  opacity: 0.3;
  cursor: default;
}
.btn {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  border: 1px solid #4a7c59;
  background: white;
  color: #2d5a3d;
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
  white-space: nowrap;
}
.btn:hover:not(:disabled) {
  background: #f0f8f0;
}
.btn.primary {
  background: #2d5a3d;
  border-color: #2d5a3d;
  color: white;
}
.btn.primary:hover:not(:disabled) {
  background: #1e3d28;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.drawer-footer {
  margin-top: auto;
  position: sticky;
  bottom: 0;
  background: white;
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 1rem 0 1.25rem;
  border-top: 1px solid #dfe8e1;
}
.drawer-enter-active,
.drawer-leave-active {
  transition: background-color 0.2s ease;
}
.drawer-enter-active .drawer,
.drawer-leave-active .drawer {
  transition: transform 0.2s ease;
}
.drawer-enter-from,
.drawer-leave-to {
  background-color: transparent;
}
.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(100%);
}
@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active .drawer,
  .drawer-leave-active .drawer {
    transition: none;
  }
}
</style>
