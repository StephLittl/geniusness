import axios from 'axios'
import { useUserStore } from '../store/userStore'

// Adds the signed-in user's access token to every API request made with the
// global axios instance, and when the server answers 401 (token expired),
// refreshes the session once and retries. If refreshing fails, signs out.
export function setupAxiosAuth(router) {
  const isAuthRoute = (url = '') => url.startsWith('/api/auth/') && !url.startsWith('/api/auth/extension-session')

  axios.interceptors.request.use((config) => {
    const store = useUserStore()
    if (store.accessToken && !isAuthRoute(config.url)) {
      config.headers.Authorization = `Bearer ${store.accessToken}`
    }
    return config
  })

  let refreshing = null

  function signOut() {
    useUserStore().clearUser()
    if (router.currentRoute.value.path !== '/login') router.push('/login')
  }

  axios.interceptors.response.use(
    (response) => response,
    async (error) => {
      const { config, response } = error
      if (response?.status !== 401 || !config || config._retried || isAuthRoute(config.url)) {
        throw error
      }

      const store = useUserStore()
      if (!store.refreshToken) {
        signOut()
        throw error
      }

      try {
        // Share one refresh between requests that fail at the same time
        refreshing ??= axios
          .post('/api/auth/refresh', { refresh_token: store.refreshToken })
          .finally(() => { refreshing = null })
        const { data } = await refreshing
        store.setTokens(data.access_token, data.refresh_token)
      } catch {
        signOut()
        throw error
      }

      config._retried = true
      config.headers.Authorization = `Bearer ${store.accessToken}`
      return axios(config)
    }
  )
}
