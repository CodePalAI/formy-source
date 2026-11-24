<template>
  <div class="auth-shell">
    <div class="mx-auto my-10 flex w-full max-w-md flex-col px-4">
      <div class="auth-card p-6 sm:p-8 text-center">
        <!-- Verifying -->
        <template v-if="state === 'pending'">
          <UIcon
            name="i-heroicons-arrow-path"
            class="mx-auto h-10 w-10 animate-spin text-brand-600"
          />
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('account_verification.verify_page.verifying') }}
          </h1>
        </template>

        <!-- Success -->
        <template v-else-if="state === 'success'">
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-green-600"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-check-circle" class="h-7 w-7" />
          </div>
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('account_verification.verify_page.success_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ $t('account_verification.verify_page.success_body') }}
          </p>
          <UButton
            class="mt-6 w-full justify-center"
            color="primary"
            size="md"
            :to="{ name: 'home' }"
            :label="$t('account_verification.verify_page.go_to_dashboard')"
          />
        </template>

        <!-- Error -->
        <template v-else>
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-yellow-100 text-yellow-600"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-exclamation-triangle" class="h-7 w-7" />
          </div>
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('account_verification.verify_page.error_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ errorMessage || $t('account_verification.verify_page.error_body') }}
          </p>

          <!-- Resend -->
          <div class="mt-6 border-t border-ink-100 pt-6 text-start">
            <p class="text-sm font-medium text-ink-700">
              {{ $t('account_verification.resend.title') }}
            </p>
            <p class="mt-1 text-sm text-ink-500">
              {{ $t('account_verification.resend.description') }}
            </p>

            <UInput
              v-if="!knownEmail"
              v-model="resendEmail"
              type="email"
              dir="ltr"
              class="mt-3 w-full"
              :disabled="isRateLimited"
              :placeholder="$t('account_verification.resend.email_placeholder')"
              autocomplete="email"
            />

            <!-- Rate-limit notice: shown instead of letting the user keep
                 hammering resend. Calm, reassuring, with a live countdown. -->
            <div
              v-if="isRateLimited"
              class="mt-3 overflow-hidden rounded-xl border border-amber-200/70 bg-amber-50/60"
              role="status"
              aria-live="polite"
            >
              <div class="flex gap-3 p-4">
                <div
                  class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"
                  aria-hidden="true"
                >
                  <UIcon name="i-heroicons-clock" class="h-5 w-5" />
                </div>
                <div class="min-w-0">
                  <p class="text-sm font-semibold text-amber-900">
                    {{ $t('account_verification.resend.rate_limited_title') }}
                  </p>
                  <p class="mt-1 text-sm leading-relaxed text-amber-800/90">
                    {{ $t('account_verification.resend.rate_limited_description') }}
                  </p>
                  <p class="mt-2 text-sm font-medium tabular-nums text-amber-900">
                    {{ $t('account_verification.resend.rate_limited_countdown', { time: countdownLabel }) }}
                  </p>
                </div>
              </div>
              <!-- Progress bar that drains as the cooldown elapses -->
              <div class="h-1 w-full bg-amber-100" aria-hidden="true">
                <div
                  class="h-full bg-amber-400 transition-[width] duration-1000 ease-linear"
                  :style="{ width: cooldownProgress + '%' }"
                />
              </div>
            </div>

            <UButton
              class="mt-3 w-full justify-center"
              color="neutral"
              variant="soft"
              size="md"
              :loading="resending"
              :disabled="resending || isRateLimited || (!knownEmail && !resendEmail)"
              :label="isRateLimited
                ? $t('account_verification.resend.cta_waiting')
                : $t('account_verification.resend.cta')"
              @click="resend"
            />
          </div>
        </template>
      </div>
    </div>
    <SiteFooter compact />
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { authApi } from '~/api/auth'

definePageMeta({
  layout: 'default',
})

const { t } = useI18n()
const route = useRoute()
const { invalidateUser } = useAuth()
const { data: currentUser, refetch: refetchUser } = useAuth().user()

useOpnSeoMeta({
  title: t('account_verification.verify_page.seo_title'),
})

const state = ref('pending') // 'pending' | 'success' | 'error'
const errorMessage = ref('')
const resending = ref(false)
const resendEmail = ref('')

// Rate-limit cooldown state. When the API answers with 429 we stop letting the
// user retry and surface a calm "please wait" notice with a live countdown.
const DEFAULT_COOLDOWN_SECONDS = 60
const cooldownRemaining = ref(0)
const cooldownTotal = ref(0)
let cooldownTimer = null

const isRateLimited = computed(() => cooldownRemaining.value > 0)

const cooldownProgress = computed(() => {
  if (cooldownTotal.value <= 0) return 0
  return Math.round((cooldownRemaining.value / cooldownTotal.value) * 100)
})

// Human-friendly remaining time: "1:05" when over a minute, "45s" otherwise.
const countdownLabel = computed(() => {
  const total = cooldownRemaining.value
  if (total >= 60) {
    const minutes = Math.floor(total / 60)
    const seconds = total % 60
    return `${minutes}:${String(seconds).padStart(2, '0')}`
  }
  return `${total}s`
})

function stopCooldown() {
  if (cooldownTimer) {
    clearInterval(cooldownTimer)
    cooldownTimer = null
  }
}

function startCooldown(seconds) {
  const safeSeconds = Math.max(1, Math.min(Math.round(seconds) || 0, 3600))
  stopCooldown()
  cooldownTotal.value = safeSeconds
  cooldownRemaining.value = safeSeconds
  cooldownTimer = setInterval(() => {
    cooldownRemaining.value -= 1
    if (cooldownRemaining.value <= 0) {
      cooldownRemaining.value = 0
      stopCooldown()
    }
  }, 1000)
}

// Pull the wait window from the standard Retry-After / X-RateLimit headers,
// falling back to the controller throttle window (6/min) when absent.
function resolveRetryAfter(err) {
  const headers = err?.response?.headers
  const retryAfter = headers?.get?.('retry-after')
  if (retryAfter != null && retryAfter !== '') {
    const asSeconds = Number(retryAfter)
    if (Number.isFinite(asSeconds) && asSeconds > 0) return asSeconds
    const asDate = Date.parse(retryAfter)
    if (!Number.isNaN(asDate)) {
      return Math.max(1, Math.ceil((asDate - Date.now()) / 1000))
    }
  }
  return DEFAULT_COOLDOWN_SECONDS
}

function isRateLimitError(err) {
  return (err?.status ?? err?.statusCode ?? err?.response?.status) === 429
}

// When the link is opened in the same authenticated session we already know
// the address, so we hide the email input and resend silently. Logged-out
// visitors (link opened in another browser) are asked for their email.
const knownEmail = computed(() => currentUser.value?.email || '')

const verificationUserId = String(route.params.user || '')

// Forward the emailed query string verbatim. The API signs *every* parameter it
// puts on the link, so cherry-picking a known subset here breaks the signature
// the moment a new one is added — which is exactly what happened when the
// `hash` email binding landed API-side and this page kept dropping it, making
// every verification link fail with "invalid or expired". Passing the query
// through untouched keeps the client agnostic to what the API chooses to sign.
const verificationQuery = { ...route.query }

// Record the page open during SSR so it remains observable even when the
// browser never executes the verification POST. The signed query protects the
// endpoint; failures stay on the page and are rendered by verify() below.
await useAsyncData(
  `email-verification-open:${verificationUserId}:${route.query.attempt || route.query.expires || 'missing'}`,
  async () => {
    if (!verificationUserId || !verificationQuery.expires || !verificationQuery.signature) {
      return false
    }

    try {
      await authApi.emailVerification.open(verificationUserId, verificationQuery)
      return true
    } catch {
      return false
    }
  },
)

async function verify() {
  const userId = route.params.user
  const { expires, signature } = verificationQuery

  if (!userId || !expires || !signature) {
    state.value = 'error'
    return
  }

  try {
    await authApi.emailVerification.verify(userId, verificationQuery)
    state.value = 'success'
    // Refresh the cached user so the publish gate lifts immediately for the
    // active session.
    invalidateUser()
    if (currentUser.value) {
      refetchUser()
    }
  } catch (err) {
    state.value = 'error'
    errorMessage.value =
      err?.data?.status || err?.response?._data?.status || ''
  }
}

async function resend() {
  if (isRateLimited.value) return

  const email = knownEmail.value || resendEmail.value
  if (!email) return

  resending.value = true
  try {
    await authApi.emailVerification.resend(email, 'verification_page')
    useAlert().success(t('account_verification.resend.success'))
  } catch (err) {
    if (isRateLimitError(err)) {
      startCooldown(resolveRetryAfter(err))
      return
    }
    useAlert().error(
      err?.data?.errors?.email?.[0] ||
        err?.data?.status ||
        t('account_verification.resend.error')
    )
  } finally {
    resending.value = false
  }
}

onMounted(() => {
  verify()
})

onUnmounted(() => {
  stopCooldown()
})
</script>
