import { defineStore } from 'pinia'

const STORAGE_KEY = 'geniusness_auth'

const EMPTY = { user: null, accessToken: null, refreshToken: null }

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...EMPTY }
    const { user, accessToken, refreshToken } = JSON.parse(raw)
    return { user: user || null, accessToken: accessToken || null, refreshToken: refreshToken || null }
  } catch {
    return { ...EMPTY }
  }
}

export const useUserStore = defineStore('user', {
  state: () => load(),
  actions: {
    persist() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          user: this.user,
          accessToken: this.accessToken,
          refreshToken: this.refreshToken
        }))
      } catch {}
    },
    setUser(userData) {
      this.user = userData
      this.persist()
    },
    setTokens(accessToken, refreshToken) {
      this.accessToken = accessToken || null
      if (refreshToken) this.refreshToken = refreshToken
      this.persist()
    },
    setAuth(userData, accessToken, refreshToken) {
      this.user = userData
      this.accessToken = accessToken || null
      this.refreshToken = refreshToken || null
      this.persist()
    },
    clearUser() {
      this.user = null
      this.accessToken = null
      this.refreshToken = null
      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {}
    }
  }
})
