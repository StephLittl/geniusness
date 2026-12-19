<template>
  <div class="connect-extension-page">
    <h1 class="page-title">Connect browser extension</h1>

    <section v-if="connected" class="connect-status connected">
      <div class="status-icon">✓</div>
      <h2>You're already connected</h2>
      <p class="status-hint">Your Geniusness extension is linked to this account. You only need to connect once per browser.</p>
      <p class="reconnect-hint">If you reinstalled the extension or use a different browser, click below to send your credentials again.</p>
      <button
        type="button"
        class="btn-secondary"
        :disabled="sending"
        @click="sendCredentials"
      >
        {{ sending ? 'Sending…' : 'Send credentials again' }}
      </button>
    </section>

    <template v-else>
      <section class="connect-status install">
        <h2>1. Install the extension</h2>
        <p class="status-hint">The Geniusness extension lets you send scores from puzzle sites (NYT Games, Washington Post Keyword, etc.) with one click. It works in Chrome, Edge, Brave and other Chromium browsers.</p>
        <a class="btn-primary download-btn" :href="downloadUrl" download>Download extension (.zip)</a>
        <span class="version-date">Last updated {{ extensionUpdated }}</span>
        <ol class="connect-steps">
          <li>Unzip the downloaded file. You'll get a folder called <code>geniusness-extension</code>. Move it somewhere you'll keep it, like your Documents folder: the browser loads the extension from that folder, so deleting or moving it removes the extension.</li>
          <li>In a new tab, go to <code>chrome://extensions</code> (in Edge, <code>edge://extensions</code>).</li>
          <li>Turn on <strong>Developer mode</strong> (a switch in the top-right corner, or the left sidebar in Edge).</li>
          <li>Click <strong>Load unpacked</strong> and choose the <code>geniusness-extension</code> folder.</li>
          <li>Optional: click the puzzle-piece icon in the toolbar and pin Geniusness so it's easy to find.</li>
          <li>Come back to this page and reload it.</li>
        </ol>
      </section>

      <section class="connect-status not-connected">
        <h2>2. Link it to your account</h2>
        <p class="status-hint">Once the extension is installed, click below to link it to your Geniusness account. You only need to do this once per browser.</p>
        <button
          type="button"
          class="btn-primary"
          :disabled="sending"
          @click="sendCredentials"
        >
          {{ sending ? 'Sending…' : 'Link extension' }}
        </button>
        <p v-if="error" class="error-msg">{{ error }}</p>
      </section>
    </template>

    <p class="update-hint">
      <strong>Updating:</strong> the extension was last updated on <strong>{{ extensionUpdated }}</strong>.
      It doesn't update itself, so if you installed it before then,
      <a :href="downloadUrl" download>download it again</a>, replace the contents of your
      <code>geniusness-extension</code> folder with the new files, then click the reload arrow on the
      extension's card in <code>chrome://extensions</code>.
    </p>
  </div>
</template>

<script>
import axios from 'axios'
import { useUserStore } from '../store/userStore'

const STORAGE_KEY = 'geniusness_extension_connected'

// Change this whenever the extension changes (YYYY-MM-DD), so users know to re-download
const EXTENSION_UPDATED = '2026-12-18'

export default {
  name: 'ConnectExtension',
  data() {
    return {
      connected: false,
      sending: false,
      error: null,
      // Parsed as a local date so it doesn't shift a day in US time zones
      extensionUpdated: new Date(`${EXTENSION_UPDATED}T00:00:00`).toLocaleDateString(undefined, {
        year: 'numeric', month: 'long', day: 'numeric'
      }),
      downloadUrl: `${import.meta.env.BASE_URL}geniusness-extension.zip`
    }
  },
  setup() {
    return { store: useUserStore() }
  },
  mounted() {
    this.connected = localStorage.getItem(STORAGE_KEY) === '1'
    this._listener = (event) => {
      if (event.data && event.data.type === 'GENIUSNESS_EXTENSION_CONNECT_RESPONSE') {
        this.sending = false
        clearTimeout(this._timeout)
        if (event.data.ok) {
          this.connected = true
          this.error = null
          localStorage.setItem(STORAGE_KEY, '1')
        } else {
          this.error = event.data.error || 'Connection failed.'
        }
      }
    }
    window.addEventListener('message', this._listener)
  },
  beforeUnmount() {
    clearTimeout(this._timeout)
    if (this._listener) {
      window.removeEventListener('message', this._listener)
    }
  },
  methods: {
    async sendCredentials() {
      this.sending = true
      this.error = null
      // The extension gets its own session, separate from this tab's
      let session
      try {
        const res = await axios.post('/api/auth/extension-session')
        session = res.data
      } catch (err) {
        this.sending = false
        this.error = err.response?.data?.error || 'Could not create a session for the extension.'
        return
      }
      const apiBaseUrl = (import.meta.env.VITE_API_URL || '').trim() || (typeof window !== 'undefined' ? window.location.origin : '')
      const appOrigin = typeof window !== 'undefined' ? window.location.origin : ''
      // If the extension isn't installed nothing answers, so don't spin forever
      clearTimeout(this._timeout)
      this._timeout = setTimeout(() => {
        if (this.sending) {
          this.sending = false
          this.error = "The extension didn't respond. Make sure it's installed and turned on, then reload this page and try again."
        }
      }, 4000)
      window.postMessage(
        {
          type: 'GENIUSNESS_EXTENSION_CONNECT',
          payload: {
            apiBaseUrl,
            appOrigin,
            userId: this.store.user?.id,
            accessToken: session.access_token,
            refreshToken: session.refresh_token
          }
        },
        window.location.origin
      )
    }
  }
}
</script>

<style scoped>
.connect-extension-page {
  max-width: 560px;
}

.page-title {
  margin: 0 0 1.5rem 0;
  font-size: 1.5rem;
  color: var(--primary-green, #2d5a3d);
}

.connect-status {
  padding: 1.5rem;
  border-radius: 8px;
  border: 1px solid #ddd;
  background: #fafafa;
}

.connect-status + .connect-status {
  margin-top: 1rem;
}

.download-btn {
  display: inline-block;
  margin: 0.25rem 0 1rem 0;
  text-decoration: none;
}

.connect-steps code,
.update-hint code {
  font-size: 0.9em;
  background: #eee;
  padding: 0.1em 0.3em;
  border-radius: 4px;
}

.version-date {
  margin-left: 0.75rem;
  color: #666;
  font-size: 0.85rem;
}

.update-hint {
  margin: 1.25rem 0 0 0;
  color: #666;
  font-size: 0.85rem;
  line-height: 1.5;
}

.update-hint a {
  color: var(--primary-green, #2d5a3d);
}

.connect-status.connected {
  background: #f0f8f0;
  border-color: var(--light-green, #4a7c59);
}

.connect-status h2 {
  margin: 0 0 0.5rem 0;
  font-size: 1.2rem;
  color: #333;
}

.connect-status.connected .status-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background: var(--light-green, #4a7c59);
  color: white;
  font-weight: bold;
  margin-bottom: 0.75rem;
}

.status-hint,
.reconnect-hint {
  margin: 0 0 0.75rem 0;
  color: #555;
  font-size: 0.95rem;
}

.reconnect-hint {
  font-size: 0.9rem;
  color: #666;
}

.connect-steps {
  margin: 0 0 1.25rem 1.25rem;
  padding: 0;
  color: #555;
  font-size: 0.95rem;
  line-height: 1.6;
}

.connect-steps li {
  margin-bottom: 0.5rem;
}

.btn-primary,
.btn-secondary {
  padding: 0.6rem 1.2rem;
  border-radius: 6px;
  font-size: 1rem;
  font-weight: 500;
  cursor: pointer;
  border: none;
}

.btn-primary {
  background: var(--light-green, #4a7c59);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: var(--primary-green, #2d5a3d);
}

.btn-secondary {
  background: #e0e0e0;
  color: #333;
}

.btn-secondary:hover:not(:disabled) {
  background: #d0d0d0;
}

.btn-primary:disabled,
.btn-secondary:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.error-msg {
  margin: 0.75rem 0 0 0;
  color: #c62828;
  font-size: 0.9rem;
}
</style>
