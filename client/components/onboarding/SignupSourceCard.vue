<template>
  <section
    v-if="show"
    :class="variant === 'banner'
      ? 'mb-6 rounded-2xl border border-ink-200 bg-white px-4 py-3.5 shadow-sm sm:px-5'
      : 'mt-7 rounded-xl border border-ink-200 bg-white p-4 sm:mt-8 sm:p-5'"
    :aria-labelledby="titleId"
    data-testid="signup-source-card"
  >
    <!--
      Answered state. The card used to simply vanish on submit, which reads as
      a glitch rather than an acknowledgement — the user taps and a block of the
      page disappears under their finger. A brief thank-you closes the loop.
    -->
    <div
      v-if="recorded"
      class="flex items-center gap-2.5 text-sm font-medium text-ink-700"
      role="status"
      data-testid="signup-source-thanks"
    >
      <span
        class="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-check" class="h-4 w-4" />
      </span>
      {{ $t('welcome.source.thanks') }}
    </div>

    <template v-else>
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <h2 :id="titleId" class="text-base font-semibold text-ink-950">
            {{ $t('welcome.source.title') }}
          </h2>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            {{ $t('welcome.source.hint') }}
          </p>
        </div>

        <!--
          Only the dashboard placement can be dismissed. On /welcome the card is
          already one-shot — that page is visited once — so a dismiss control
          there would be a second decision for no benefit.
        -->
        <UButton
          v-if="variant === 'banner'"
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-heroicons-x-mark"
          :aria-label="$t('welcome.source.dismiss')"
          data-testid="signup-source-dismiss"
          @click="dismiss"
        />
      </div>

      <div class="mt-3 flex flex-wrap gap-2">
        <button
          v-for="option in options"
          :key="option"
          type="button"
          :disabled="saving"
          :aria-expanded="option === 'other' ? selected === 'other' : undefined"
          :aria-controls="option === 'other' ? noteId : undefined"
          :class="[
            'inline-flex min-h-11 items-center rounded-lg border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
            selected === option
              ? 'border-brand-500 bg-brand-50 text-brand-800'
              : 'border-ink-200 bg-white text-ink-700 hover:border-brand-300 hover:bg-brand-50/50',
          ]"
          :data-testid="`signup-source-${option}`"
          @click="select(option)"
        >
          {{ $t(`welcome.source.options.${option}`) }}
        </button>
      </div>

      <div
        v-if="selected === 'other'"
        :id="noteId"
        class="mt-3 flex flex-wrap items-center gap-2"
      >
        <input
          ref="noteInput"
          v-model="note"
          type="text"
          :dir="fieldDir(note)"
          maxlength="120"
          :aria-label="$t('welcome.source.other_placeholder')"
          class="min-h-11 min-w-0 flex-1 rounded-lg border border-ink-200 px-3 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          :placeholder="$t('welcome.source.other_placeholder')"
          data-testid="signup-source-other-note"
          @keyup.enter="submit('other', note)"
        >
        <UButton
          color="primary"
          size="md"
          class="min-h-11"
          :loading="saving"
          :disabled="saving"
          :label="$t('welcome.source.submit')"
          data-testid="signup-source-other-submit"
          @click="submit('other', note)"
        />
      </div>
    </template>
  </section>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
/**
 * "How did you hear about us" — the single place this question is asked.
 *
 * The column behind it (`hear_about_us`) existed for a long time with no input
 * ever bound to it, so every account was stored with an empty source. It is
 * deliberately kept off the register form, which is a conversion surface; it is
 * asked once the account already exists, where an ignored question costs
 * nothing.
 *
 * Rendered in two places, because /welcome alone does not reach everyone:
 * `resolvePostAuthDestination` sends users with paid intent straight to
 * checkout and invited users straight to the dashboard, so neither group would
 * ever be asked. The dashboard placement is the safety net — dismissible, and
 * self-limiting to recent sign-ups so it can never nag a long-standing account.
 *
 * Answering is write-once server side, so the two placements cannot disagree
 * and a double-tap or a second tab cannot rewrite an answer.
 */
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { authApi } from '~/api/auth'
import { SIGNUP_SOURCE_KEYS } from '~/lib/signup-sources.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  /** `page` sits inline on /welcome; `banner` sits above the dashboard. */
  variant: {
    type: String,
    default: 'page',
    validator: (value) => ['page', 'banner'].includes(value),
  },
})

/** How long after sign-up the dashboard still bothers asking. */
const BANNER_MAX_ACCOUNT_AGE_DAYS = 30

/**
 * How long the thank-you stays before the card retires itself.
 *
 * Long enough to be read, short enough that a dashboard the user is about to
 * work in does not keep a spent banner at the top of it. On /welcome the page
 * is left long before this matters.
 */
const THANKS_VISIBLE_MS = 4000

const { logEvent } = useAmplitude()
const { data: user } = useAuth().user()
const authStore = useAuthStore()

const options = SIGNUP_SOURCE_KEYS
const selected = ref(null)
const note = ref('')
const noteInput = ref(null)
const saving = ref(false)
const recorded = ref(false)
const dismissed = ref(false)
let thanksTimer = null

onUnmounted(() => {
  if (thanksTimer) clearTimeout(thanksTimer)
})

const uid = useId()
const titleId = `signup-source-title-${uid}`
const noteId = `signup-source-note-${uid}`

const accountAgeDays = computed(() => {
  const createdAt = user.value?.created_at
  if (!createdAt) return null

  const created = parseTimestamp(createdAt)?.getTime()
  if (!Number.isFinite(created)) return null

  return (Date.now() - created) / 86400000
})

const show = computed(() => {
  if (!user.value || dismissed.value) return false
  // Only the account holder can answer; staff impersonating never see it.
  if (authStore.isImpersonating) return false
  // `recorded` keeps the card mounted through the thank-you state, which the
  // server flag would otherwise unmount the instant the user answers.
  if (recorded.value) return true
  if (user.value.signup_source_recorded) return false

  if (props.variant === 'banner') {
    const age = accountAgeDays.value
    // An unknown age means we cannot prove the account is recent, so stay quiet
    // rather than risk asking someone who signed up years ago.
    if (age === null || age > BANNER_MAX_ACCOUNT_AGE_DAYS) return false
  }

  return true
})

function select(option) {
  selected.value = option

  if (option === 'other') {
    // The field is revealed by this same click, so focus has to wait for it to
    // exist — otherwise the user taps "other" and then has to tap again.
    nextTick(() => noteInput.value?.focus())
    return
  }

  submit(option)
}

function submit(source, value = null) {
  if (saving.value) return
  saving.value = true

  authApi.user
    .recordSignupSource(source, value?.trim() || null)
    .then(() => {
      recorded.value = true
      logEvent('signup_source_recorded', { source, placement: props.variant })

      thanksTimer = setTimeout(() => {
        dismissed.value = true
      }, THANKS_VISIBLE_MS)
    })
    .catch(() => {
      // Analytics-only. Never block or alarm a user over it — just stop asking
      // for this session and let the other placement try again later.
      dismissed.value = true
    })
    .finally(() => {
      saving.value = false
    })
}

function dismiss() {
  dismissed.value = true
  logEvent('signup_source_dismissed', { placement: props.variant })
}
</script>
