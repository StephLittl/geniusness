<template>
  <div class="leagues-page">
    <div class="page-header">
      <h1>My Leagues</h1>
      <div class="actions">
        <router-link to="/leagues/create" class="btn primary">Create League</router-link>
        <router-link to="/leagues/join" class="btn">Join League</router-link>
      </div>
    </div>

    <section v-if="loading" class="loading">Loading…</section>
    <section v-else-if="leagues.length === 0" class="empty">
      <p>You're not in any leagues yet.</p>
      <p>Create one or join with an invite code.</p>
    </section>
    <section v-else class="leagues-grid">
      <LeagueBoard
        v-for="league in leagues"
        :key="league.leagueid"
        :league="league"
        :standings="leagueStandings[league.leagueid] || null"
        :current-user-id="store.user?.id"
        show-settings
        @settings="settingsLeagueId = league.leagueid"
      />
    </section>

    <LeagueSettings
      :league-id="settingsLeagueId"
      :open="!!settingsLeagueId"
      @close="settingsLeagueId = null"
      @saved="loadData"
    />
  </div>
</template>

<script>
import { useUserStore } from '../store/userStore'
import axios from 'axios'
import LeagueBoard from '../components/LeagueBoard.vue'
import LeagueSettings from '../components/LeagueSettings.vue'

export default {
  components: { LeagueBoard, LeagueSettings },
  data() {
    return {
      settingsLeagueId: null,
      leagues: [],
      loading: true,
      leagueStandings: {}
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
  methods: {
    // Leagues and every league's current-period standings, in two parallel requests
    async loadData() {
      this.loading = true
      try {
        const [leaguesRes, standingsRes] = await Promise.all([
          axios.get('/api/league/my'),
          axios.get('/api/standings/my').catch((err) => {
            console.error(err)
            return { data: { standings: {} } }
          })
        ])
        this.leagues = leaguesRes.data.leagues || []
        this.leagueStandings = standingsRes.data.standings || {}
      } catch (err) {
        console.error(err)
      } finally {
        this.loading = false
      }
    }
  }
}
</script>

<style scoped>
.leagues-page {
  max-width: 1200px;
  margin: 0 auto;
}
.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 2rem;
  flex-wrap: wrap;
  gap: 1rem;
}
.actions {
  display: flex;
  gap: 0.5rem;
}
.btn {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  text-decoration: none;
  border: 1px solid #4a7c59;
  font-size: 0.9rem;
  background: white;
  color: #2d5a3d;
}
.btn.primary {
  background: #2d5a3d;
  color: white;
  border-color: #2d5a3d;
}
.btn:hover {
  background: #f0f8f0;
}
.btn.primary:hover {
  background: #1e3d28;
}
.leagues-grid {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.loading,
.empty {
  color: #666;
  margin: 2rem 0;
  text-align: center;
}
</style>
