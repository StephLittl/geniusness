<template>
  <div class="signup">
    <h2>Sign Up</h2>
    <form @submit.prevent="signup">
      <div>
        <input v-model="firstName" placeholder="First name" />
      </div>
      <div>
        <input v-model="lastName" placeholder="Last name" />
      </div>
      <div>
        <input v-model="username" placeholder="Username" required />
      </div>
      <div>
        <input v-model="email" type="email" placeholder="Email" required />
      </div>
      <div>
        <input v-model="password" type="password" placeholder="Password" autocomplete="new-password" required />
      </div>
      <ul class="password-rules">
        <li v-for="rule in passwordRules" :key="rule.label" :class="{ met: rule.met }">
          {{ rule.met ? '✓' : '•' }} {{ rule.label }}
        </li>
      </ul>
      <div>
        <input v-model="confirmPassword" type="password" placeholder="Confirm password" autocomplete="new-password" required />
      </div>
      <p v-if="confirmPassword && !passwordsMatch" class="hint">Passwords don't match</p>
      <button type="submit" :disabled="!canSubmit">Sign Up</button>
    </form>
    <p v-if="error" class="error">{{ error }}</p>
    <p><router-link to="/login">Already have an account? Log in</router-link></p>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'

const router = useRouter()
const firstName = ref('')
const lastName = ref('')
const username = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const error = ref(null)

// Keep in sync with checkPassword in server/routes/auth.js
const passwordRules = computed(() => [
  { label: 'At least 8 characters', met: password.value.length >= 8 },
  { label: 'At least one letter', met: /[A-Za-z]/.test(password.value) },
  { label: 'At least one number', met: /[0-9]/.test(password.value) }
])
const passwordsMatch = computed(() => password.value === confirmPassword.value)
const canSubmit = computed(() =>
  passwordRules.value.every(r => r.met) && passwordsMatch.value
)

async function signup() {
  error.value = null
  if (!canSubmit.value) return
  try {
    const res = await axios.post('/api/auth/signup', {
      firstName: firstName.value,
      lastName: lastName.value,
      username: username.value,
      email: email.value,
      password: password.value
    })
    // Store user temporarily for game selection
    const { useUserStore } = await import('../store/userStore')
    const store = useUserStore()
    store.setAuth(
      { id: res.data.user.id, email: res.data.user.email, username: username.value },
      res.data.access_token,
      res.data.refresh_token
    )
    // If the server could not sign the new account in, fall back to the login page
    router.push(res.data.access_token ? '/games/select' : '/login')
  } catch (err) {
    error.value = err.response?.data?.error || 'Signup failed'
  }
}
</script>

<style scoped>
.signup { max-width: 400px; margin: auto; }
.signup input { display: block; width: 100%; margin-bottom: 0.5rem; padding: 0.5rem; }
.error { color: #e74; margin-top: 1rem; }
.password-rules { list-style: none; padding: 0; margin: 0 0 0.75rem; font-size: 0.9rem; color: #888; }
.password-rules li.met { color: #2a2; }
.hint { color: #e74; font-size: 0.9rem; margin: -0.25rem 0 0.5rem; }
.signup button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
  