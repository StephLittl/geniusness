<template>
  <div class="manage-games-page">
    <h1>Manage My Games</h1>
    <p class="hint">Drag games to reorder them or to move them between lists. Your home page shows them in this order. Games from your leagues stay in My Games.</p>

    <section v-if="loading" class="loading">Loading…</section>
    <div v-else class="lists" :class="{ dragging: !!dragId }">
      <section class="list-panel">
        <h2>My Games <span class="count">{{ myGames.length }}</span></h2>
        <ul class="game-list" data-list="mine">
          <li
            v-for="(game, i) in myGames"
            :key="game.gameid"
            :data-gameid="game.gameid"
            class="game-row"
            :class="{ 'is-dragging': dragId === game.gameid }"
            :style="{ borderLeftColor: game.color || '#4a7c59' }"
            :title="game.scoring_info || ''"
            @pointerdown="startDrag($event, game)"
          >
            <span
              class="handle"
              tabindex="0"
              role="button"
              :aria-label="`Move ${game.name}. Use the up and down arrow keys to reorder.`"
              @keydown.up.prevent="moveBy(i, -1)"
              @keydown.down.prevent="moveBy(i, 1)"
            >⋮⋮</span>
            <span class="name" :style="{ color: game.color || '#2d5a3d' }">{{ game.name }}</span>
            <span v-if="game.inLeagueGames" class="league-badge" title="From one of your leagues: it can't be removed">League</span>
            <button
              v-else
              type="button"
              class="row-btn"
              :aria-label="`Remove ${game.name}`"
              title="Remove"
              @pointerdown.stop
              @click="removeGame(game)"
            >×</button>
          </li>
          <li v-if="!myGames.length" class="empty-row">Drag games here</li>
        </ul>
      </section>

      <section class="list-panel">
        <h2>Other Games <span class="count">{{ otherGames.length }}</span></h2>
        <ul class="game-list" data-list="other">
          <li
            v-for="game in otherGames"
            :key="game.gameid"
            :data-gameid="game.gameid"
            class="game-row other"
            :class="{ 'is-dragging': dragId === game.gameid }"
            :style="{ borderLeftColor: game.color || '#4a7c59' }"
            :title="game.scoring_info || ''"
            @pointerdown="startDrag($event, game)"
          >
            <span class="handle" aria-hidden="true">⋮⋮</span>
            <span class="name" :style="{ color: game.color || '#2d5a3d' }">{{ game.name }}</span>
            <button
              type="button"
              class="row-btn add"
              :aria-label="`Add ${game.name}`"
              title="Add"
              @pointerdown.stop
              @click="addGame(game)"
            >+</button>
          </li>
          <li v-if="!otherGames.length" class="empty-row">All games added</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script>
import { useUserStore } from '../store/userStore'
import axios from 'axios'

const byName = (a, b) => (a.name || '').localeCompare(b.name || '')

export default {
  data() {
    return {
      myGames: [],
      otherGames: [],
      loading: true,
      dragId: null,
      dragStart: null
    }
  },
  setup() {
    const store = useUserStore()
    return { store }
  },
  async created() {
    if (!this.store.user?.id) return
    await this.loadData()
  },
  beforeUnmount() {
    this.stopListening()
  },
  methods: {
    async loadData() {
      this.loading = true
      try {
        const [gamesRes, userGamesRes] = await Promise.all([
          axios.get('/api/league/games'),
          axios.get(`/api/user-games/${this.store.user.id}`)
        ])
        // The server returns the user's games already in their saved order
        this.myGames = userGamesRes.data.games || []
        const mine = new Set(this.myGames.map(g => g.gameid))
        this.otherGames = (gamesRes.data.games || []).filter(g => !mine.has(g.gameid)).sort(byName)
      } catch (err) {
        console.error(err)
      } finally {
        this.loading = false
      }
    },

    // --- Dragging (pointer events, so it works with mouse and touch) ---
    startDrag(e, game) {
      if (e.button !== 0) return
      // On touch, only the handle starts a drag so the page can still scroll
      if (e.pointerType !== 'mouse' && !e.target.closest('.handle')) return
      e.preventDefault()
      this.dragId = game.gameid
      this.dragStart = {
        inMine: this.myGames.some(g => g.gameid === game.gameid),
        order: this.myGames.map(g => g.gameid).join(',')
      }
      window.addEventListener('pointermove', this.onDragMove)
      window.addEventListener('pointerup', this.endDrag)
      window.addEventListener('pointercancel', this.endDrag)
    },
    onDragMove(e) {
      if (!this.dragId) return
      const el = document.elementFromPoint(e.clientX, e.clientY)
      const listEl = el?.closest('[data-list]')
      if (!listEl) return
      const target = listEl.dataset.list
      const game = this.myGames.find(g => g.gameid === this.dragId) ||
        this.otherGames.find(g => g.gameid === this.dragId)
      if (!game) return
      // League games stay in My Games
      if (target === 'other' && game.inLeagueGames) return

      if (target === 'other') {
        if (this.otherGames.includes(game)) return
        this.myGames = this.myGames.filter(g => g !== game)
        this.otherGames = [...this.otherGames, game].sort(byName)
        return
      }

      // Work out where in My Games the pointer is
      const rowEl = el.closest('[data-gameid]')
      const without = this.myGames.filter(g => g !== game)
      let index = without.length
      if (rowEl && rowEl.dataset.gameid !== game.gameid) {
        const overIndex = without.findIndex(g => g.gameid === rowEl.dataset.gameid)
        if (overIndex !== -1) {
          const rect = rowEl.getBoundingClientRect()
          index = e.clientY > rect.top + rect.height / 2 ? overIndex + 1 : overIndex
        }
      } else if (rowEl) {
        return // over itself: stay put
      }
      const current = this.myGames.indexOf(game)
      if (current === index && this.myGames.length === without.length + 1) return
      without.splice(index, 0, game)
      this.myGames = without
      this.otherGames = this.otherGames.filter(g => g !== game)
    },
    stopListening() {
      window.removeEventListener('pointermove', this.onDragMove)
      window.removeEventListener('pointerup', this.endDrag)
      window.removeEventListener('pointercancel', this.endDrag)
    },
    async endDrag() {
      this.stopListening()
      const id = this.dragId
      const start = this.dragStart
      this.dragId = null
      this.dragStart = null
      if (!id || !start) return
      const nowInMine = this.myGames.some(g => g.gameid === id)
      const orderChanged = this.myGames.map(g => g.gameid).join(',') !== start.order
      if (nowInMine === start.inMine && !orderChanged) return
      await this.save(async () => {
        if (nowInMine && !start.inMine) await this.postAdd(id)
        if (!nowInMine && start.inMine) await axios.delete(`/api/user-games/${this.store.user.id}/${id}`)
      })
    },

    // --- Buttons and keyboard ---
    async addGame(game) {
      this.otherGames = this.otherGames.filter(g => g !== game)
      this.myGames = [...this.myGames, game]
      await this.save(() => this.postAdd(game.gameid))
    },
    async removeGame(game) {
      if (game.inLeagueGames) return
      this.myGames = this.myGames.filter(g => g !== game)
      this.otherGames = [...this.otherGames, game].sort(byName)
      await this.save(() => axios.delete(`/api/user-games/${this.store.user.id}/${game.gameid}`))
    },
    async moveBy(i, delta) {
      const j = i + delta
      if (j < 0 || j >= this.myGames.length) return
      const list = [...this.myGames]
      ;[list[i], list[j]] = [list[j], list[i]]
      this.myGames = list
      await this.save()
      this.$nextTick(() => {
        this.$el.querySelectorAll('[data-list="mine"] .handle')[j]?.focus()
      })
    },

    // --- Saving ---
    postAdd(gameId) {
      return axios.post(`/api/user-games/${this.store.user.id}`, { gameIds: [gameId] })
    },
    // Runs a membership change (if any), then saves the order of My Games
    async save(change) {
      try {
        if (change) await change()
        await axios.put(`/api/user-games/${this.store.user.id}/order`, {
          gameIds: this.myGames.map(g => g.gameid)
        })
      } catch (err) {
        alert(err.response?.data?.error || 'Failed to update games')
        await this.loadData()
      }
    }
  }
}
</script>

<style scoped>
.manage-games-page {
  max-width: 820px;
  margin: 0 auto;
}
.hint {
  color: #666;
  margin-bottom: 1.25rem;
}
.lists {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.25rem;
  align-items: start;
}
@media (max-width: 640px) {
  .lists {
    grid-template-columns: 1fr;
  }
}
.list-panel h2 {
  font-size: 1rem;
  margin: 0 0 0.5rem;
  color: #2d5a3d;
}
.count {
  font-weight: normal;
  color: #888;
  font-size: 0.85rem;
  margin-left: 0.25rem;
}
.game-list {
  list-style: none;
  margin: 0;
  padding: 0.5rem;
  min-height: 3rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  border: 1px dashed transparent;
  border-radius: 10px;
  background: #f6f8f6;
}
.lists.dragging .game-list {
  border-color: #b5c9ba;
}
.game-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid #cfdcd2;
  border-left: 4px solid #4a7c59;
  border-radius: 6px;
  background: white;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}
.lists.dragging,
.lists.dragging .game-row {
  cursor: grabbing;
}
.game-row.is-dragging {
  opacity: 0.55;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
.game-row.other .name {
  opacity: 0.75;
}
.handle {
  color: #aaa;
  font-size: 0.8rem;
  letter-spacing: -2px;
  padding: 0.15rem 0.2rem;
  touch-action: none;
  border-radius: 3px;
}
.handle:focus-visible {
  outline: 2px solid #4a7c59;
}
.name {
  flex: 1;
  font-weight: 600;
  font-size: 0.95rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.league-badge {
  font-size: 0.7rem;
  color: #4a7c59;
  background: #e8f0ea;
  border-radius: 999px;
  padding: 0.1rem 0.5rem;
}
.row-btn {
  border: none;
  background: transparent;
  color: #999;
  font-size: 1.1rem;
  line-height: 1;
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  border-radius: 4px;
  cursor: pointer;
}
.row-btn:hover {
  background: #f0f0f0;
  color: #c0392b;
}
.row-btn.add:hover {
  color: #2d5a3d;
}
.empty-row {
  color: #999;
  font-size: 0.85rem;
  text-align: center;
  padding: 0.6rem;
}
.loading {
  color: #666;
  margin: 2rem 0;
}
</style>
