<template>
  <div
    :dir="direction"
    class="auth-shell min-h-screen py-10 sm:py-14"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col px-4">
      <header class="mb-6">
        <h1 class="text-xl font-semibold text-ink-900">
          {{ $t('notification_preferences.title') }}
        </h1>
        <p class="mt-1.5 text-sm leading-relaxed text-ink-600">
          {{ $t('notification_preferences.subtitle') }}
        </p>
        <!--
          A reserved slot rather than a line that appears when the answer
          lands. The address is the last thing to arrive and the first thing
          under the heading, so letting it push the card down would shift the
          whole page under a finger already reaching for a switch.

          The address itself is a measurement, not prose: it is the one thing
          here read character by character, and it is Latin script on a
          right-to-left page. Forced LTR stops the bidi algorithm reordering
          "a.b@c.com" around its dots.
        -->
        <p class="mt-3 flex min-h-5 items-center text-[0.8125rem] text-ink-500">
          <template v-if="state?.email">
            {{ $t('notification_preferences.for_address') }}&nbsp;<bdi
              dir="ltr"
              class="font-mono text-ink-700"
            >{{ state.email }}</bdi>
          </template>
          <span
            v-else-if="loading"
            class="h-3 w-48 rounded bg-ink-100"
            aria-hidden="true"
          />
        </p>
      </header>

      <!--
        Skeleton, not a spinner. The shape of the answer is already known, so
        showing it keeps the page from jumping when the answer lands.
      -->
      <div
        v-if="loading"
        class="auth-card p-5 sm:p-6"
        aria-hidden="true"
      >
        <div class="space-y-5">
          <div
            v-for="n in 2"
            :key="n"
            class="flex items-start gap-4"
          >
            <div class="min-w-0 flex-1 space-y-2">
              <div class="h-4 w-2/5 rounded bg-ink-100" />
              <div class="h-3 w-4/5 rounded bg-ink-100/70" />
            </div>
            <div class="mx-1.5 my-3 h-5 w-9 shrink-0 rounded-full bg-ink-100" />
          </div>
        </div>
      </div>

      <div
        v-else-if="loadError"
        class="auth-card p-5 sm:p-6"
        role="alert"
      >
        <div class="flex gap-3">
          <div
            class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600"
            aria-hidden="true"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="h-5 w-5"
            />
          </div>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-ink-900">
              {{ $t('notification_preferences.load_error_title') }}
            </p>
            <!--
              Cause and recovery, not "something went wrong". A link from an
              email is time-limited, and a reader who cannot tell an expired
              link from a broken product has no next step to take.
            -->
            <p class="mt-1 text-sm leading-relaxed text-ink-600">
              {{ loadError }}
            </p>
            <!--
              min-h-11 on every button here, including this one. Nuxt UI's `sm`
              is 28px tall, and these three — retry, resume, stop — are the only
              buttons on a page somebody reaches on a phone from a mail client.
              A consent control that needs a careful thumb is one people give up
              on, and the thing they do instead is press spam.
            -->
            <UButton
              class="mt-4 min-h-11"
              data-test="retry"
              color="neutral"
              variant="subtle"
              size="sm"
              :label="$t('notification_preferences.try_again')"
              @click="load"
            />
          </div>
        </div>
      </div>

      <template v-else-if="state">
        <!--
          Not deliverable, and not for a reason anybody can undo from here — a
          bounce, a complaint, or a block an operator added. Said first and
          plainly, because underneath it are two switches that would otherwise
          promise mail that is not going to arrive.
        -->
        <div
          v-if="state.blocked"
          class="mb-4 rounded-xl border border-ink-200 bg-ink-50/60 p-4"
        >
          <p class="text-sm font-semibold text-ink-900">
            {{ $t('notification_preferences.blocked_title') }}
          </p>
          <p class="mt-1 text-sm leading-relaxed text-ink-600">
            {{ $t('notification_preferences.blocked_body') }}
          </p>
        </div>

        <!--
          Everything stopped. First and alone, because while it is true it is
          the only fact on the page that matters — the toggles below would each
          otherwise claim to control something already switched off.
        -->
        <div
          v-if="state.stopped_all"
          class="mb-4 rounded-xl border border-amber-200/80 bg-amber-50/60 p-4"
        >
          <p class="text-sm font-semibold text-amber-900">
            {{ $t('notification_preferences.stopped_all_title') }}
          </p>
          <p class="mt-1 text-sm leading-relaxed text-amber-800">
            {{ $t('notification_preferences.stopped_all_body') }}
          </p>
          <UButton
            class="mt-3 min-h-11"
            data-test="resume"
            color="neutral"
            variant="solid"
            size="sm"
            :loading="saving === 'resume'"
            :label="$t('notification_preferences.resume')"
            @click="resumeAll"
          />
        </div>

        <section class="auth-card p-5 sm:p-6">
          <h2 class="text-[0.9375rem] font-semibold text-ink-900">
            {{ $t('notification_preferences.optional_heading') }}
          </h2>

          <ul class="mt-4 space-y-5">
            <li
              v-for="topic in state.topics"
              :key="topic.key"
              class="flex items-start gap-4"
            >
              <div class="min-w-0 flex-1">
                <!--
                  A span rather than a <label for>: USwitch renders a
                  <button role="switch">, and a label cannot name a button. The
                  switch is named by this text through aria-labelledby and
                  explained by the line under it through aria-describedby.

                  The text is a hit target the way a working label would have
                  been — but only the text. The whole row is not clickable: a
                  250px target that withdraws consent is how somebody switches
                  us off without noticing they did.
                -->
                <span
                  :id="`topic-${topic.key}-label`"
                  class="inline-flex min-h-11 items-center text-sm font-medium"
                  :class="topicDisabled(topic) ? 'cursor-not-allowed text-ink-500' : 'cursor-pointer text-ink-900'"
                  @click="topicDisabled(topic) || setTopic(topic.key, !topic.subscribed)"
                >
                  {{ $t(`notification_preferences.topics.${topic.key}.label`) }}
                </span>
                <p
                  :id="`topic-${topic.key}-help`"
                  class="text-[0.8125rem] leading-relaxed text-ink-600"
                >
                  {{ $t(`notification_preferences.topics.${topic.key}.help`) }}
                </p>
              </div>

              <!--
                The switch sits at the trailing edge, matching every other
                settings list in the product, so a column of them scans as a
                column instead of as text with widgets embedded in it.

                The ::before overlay raises the pointer target to 44px without
                changing the control's visual size.
              -->
              <USwitch
                :id="`topic-${topic.key}`"
                class="mx-1.5 my-3 shrink-0"
                :model-value="topic.subscribed"
                :disabled="topicDisabled(topic)"
                :aria-labelledby="`topic-${topic.key}-label`"
                :aria-describedby="`topic-${topic.key}-help`"
                :ui="{
                  base: 'relative before:absolute before:top-1/2 before:left-1/2 before:size-11 before:-translate-x-1/2 before:-translate-y-1/2 before:content-[\'\']'
                }"
                @update:model-value="(value) => setTopic(topic.key, value)"
              />
            </li>
          </ul>

          <!--
            Not a disabled toggle. A disabled control says "you may do this, but
            not yet", and sends the reader looking for whatever unlocks it.
            These emails genuinely cannot be switched off, so the honest
            rendering is a sentence rather than a control that looks broken.
          -->
          <div class="mt-6 border-t border-ink-100 pt-5">
            <div class="flex gap-3">
              <UIcon
                name="i-heroicons-lock-closed"
                class="mt-0.5 h-4 w-4 shrink-0 text-ink-400"
                aria-hidden="true"
              />
              <div class="min-w-0">
                <p class="text-sm font-medium text-ink-800">
                  {{ $t('notification_preferences.always_on_title') }}
                </p>
                <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-600">
                  {{ $t('notification_preferences.always_on_body') }}
                </p>
              </div>
            </div>
          </div>
        </section>

        <!--
          Arrived from an email link with no matching account. Said here rather
          than letting a toggle fail on tap: a control that accepts a press and
          then reverts is worse than one that explains itself first.
        -->
        <p
          v-if="!state.identified && !state.stopped_all"
          class="mt-3 px-1 text-[0.8125rem] leading-relaxed text-ink-500"
        >
          {{ $t('notification_preferences.unidentified_help') }}
        </p>

        <!--
          Separated from the per-topic controls, and last. It is the blunt,
          hard-to-undo option; beside the toggles it becomes an easy mis-tap for
          somebody who only wanted less of one thing.
        -->
        <section
          v-if="!state.stopped_all"
          class="mt-8"
        >
          <div class="rounded-xl border border-ink-200/80 bg-ink-50/40 p-4 sm:p-5">
            <h2 class="text-sm font-semibold text-ink-900">
              {{ $t('notification_preferences.stop_all_heading') }}
            </h2>
            <p class="mt-1 text-[0.8125rem] leading-relaxed text-ink-600">
              {{ $t('notification_preferences.stop_all_body') }}
            </p>
            <UButton
              class="mt-3 min-h-11"
              data-test="stop-all"
              color="neutral"
              variant="outline"
              size="sm"
              :loading="saving === 'stop_all'"
              :label="$t('notification_preferences.stop_all_action')"
              @click="stopAll"
            />
          </div>
        </section>

        <!--
          One live region for the page, after the controls it reports on. It
          never takes focus: somebody using a screen reader should hear the
          result of a toggle and still be standing on that toggle.
        -->
        <p
          class="mt-5 min-h-5 px-1 text-[0.8125rem] font-medium"
          :class="saveError ? 'text-red-600' : 'text-emerald-700'"
          role="status"
          aria-live="polite"
        >
          {{ saveError || savedMessage }}
        </p>
      </template>
    </div>
  </div>
</template>

<script setup>
import { emailPreferencesApi } from '~/api/emailPreferences'
import { useAppDirection } from '~/composables/useAppDirection'

/**
 * Notification settings.
 *
 * Reachable two ways on purpose. Sixteen shipped templates render a "manage
 * your preferences" footer link, and until now it pointed at a route that
 * existed on neither side — so the gentlest way we offered somebody to ask for
 * less mail was a 404. A reader who tries that and fails does not try again;
 * they press the button marked spam, which costs the sending domain that
 * password resets also depend on.
 *
 * So it has to work with no session, from a mail client, months after the send.
 */
definePageMeta({ layout: 'default' })

const route = useRoute()
const { direction } = useAppDirection()
const { t } = useI18n()

// A signature in the query means the reader came from an email footer.
// Forwarded verbatim rather than cherry-picked: the API signs every parameter
// it puts on the link, so naming a known subset breaks the moment a new one is
// added — which is exactly how the verification links broke once already.
const signedSearch = ref('')

const state = ref(null)
const loading = ref(true)
const loadError = ref('')
const saveError = ref('')
const savedMessage = ref('')
/** Which single control is mid-write, so only that one shows a pending state. */
const saving = ref('')

let clearSavedTimer = null

function rawSearchFromRoute() {
  const fullPath = String(route.fullPath || '')
  const queryIndex = fullPath.indexOf('?')

  return queryIndex === -1 ? '' : fullPath.slice(queryIndex)
}

function currentRawSearch() {
  if (import.meta.client && window.location.search) {
    return window.location.search
  }

  return rawSearchFromRoute()
}

function hasSignature(rawSearch) {
  return /(?:^\?|&)signature=/.test(String(rawSearch || ''))
}

function announceSaved() {
  saveError.value = ''
  savedMessage.value = t('notification_preferences.saved')

  if (clearSavedTimer) clearTimeout(clearSavedTimer)
  // Cleared rather than left standing, so the next change is announced as a
  // new message instead of being swallowed as an unchanged live region.
  clearSavedTimer = setTimeout(() => {
    savedMessage.value = ''
  }, 4000)
}

function messageFor(error, fallbackKey) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status
  const detail = error?.data?.message ?? error?.response?._data?.message

  if (status === 401 || status === 403) {
    // No link was opened here, so nothing has expired: they are signed out.
    return t(signedSearch.value ? 'notification_preferences.link_expired' : 'notification_preferences.sign_in_required')
  }

  return detail || t(fallbackKey)
}

function load() {
  loading.value = true
  loadError.value = ''

  const request = signedSearch.value
    ? emailPreferencesApi.signed.get(signedSearch.value)
    : emailPreferencesApi.mine.get()

  return request
    .then((data) => {
      state.value = data
    })
    .catch((error) => {
      loadError.value = messageFor(error, 'notification_preferences.load_error_body')
    })
    .finally(() => {
      loading.value = false
    })
}

function write(payload, pendingKey) {
  saving.value = pendingKey
  saveError.value = ''

  const request = signedSearch.value
    ? emailPreferencesApi.signed.update(signedSearch.value, payload)
    : emailPreferencesApi.mine.update(payload)

  return request
    .then((data) => {
      // The server's view replaces ours wholesale. Patching optimistically
      // would let the page keep showing a toggle as "on" after a write the
      // server refused — a control lying about its own effect.
      state.value = data
      announceSaved()
    })
    .catch((error) => {
      savedMessage.value = ''
      saveError.value = messageFor(error, 'notification_preferences.save_error')
    })
    .finally(() => {
      saving.value = ''
    })
}

function setTopic(topic, subscribed) {
  return write({ topic, subscribed }, topic)
}

/**
 * Whether a topic switch can be operated, and why not when it cannot.
 *
 * Three separate reasons, each stated somewhere visible on the page: the whole
 * lot is paused (banner above), there is no account behind the address to
 * record a per-topic choice against (line below), or this one control is
 * mid-write.
 */
function topicDisabled(topic) {
  return state.value.stopped_all || !state.value.identified || saving.value === topic.key
}

function stopAll() {
  return write({ stop_all: true }, 'stop_all')
}

function resumeAll() {
  // The mirror of stop_all, not a per-topic write. Somebody who arrived from an
  // email footer with no account can still have stopped everything, and a
  // per-topic write is exactly what the API refuses for them — so resuming
  // through one would have failed for the readers most likely to need it.
  //
  // Lifting the blanket stop restores whatever granular choices they had
  // before, because those were never deleted.
  return write({ stop_all: false }, 'resume')
}

onMounted(() => {
  const rawSearch = currentRawSearch()
  signedSearch.value = hasSignature(rawSearch) ? rawSearch : ''

  load()
})

onBeforeUnmount(() => {
  if (clearSavedTimer) clearTimeout(clearSavedTimer)
})

useOpnSeoMeta({
  title: t('notification_preferences.title'),
  robots: 'noindex, nofollow',
})
</script>
