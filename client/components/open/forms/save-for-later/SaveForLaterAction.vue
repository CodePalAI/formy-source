<template>
  <div
    v-if="visible"
    class="save-later w-full"
    data-testid="save-for-later"
    @keydown.esc.stop="onEscape"
  >
    <div
      class="flex flex-col gap-0.5"
      :class="alignClass"
    >
      <button
        ref="trigger"
        type="button"
        class="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-neutral-600 transition-colors duration-150 hover:bg-neutral-900/5 hover:text-neutral-900 active:bg-neutral-900/10 motion-reduce:transition-none dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white dark:active:bg-white/15"
        :aria-expanded="open ? 'true' : 'false'"
        :aria-controls="panelId"
        data-testid="save-for-later-trigger"
        @click="toggle"
      >
        <Icon
          :name="saveForLater.lastSaved.value ? 'i-heroicons-bookmark-solid' : 'i-heroicons-bookmark'"
          class="size-[18px] shrink-0"
          aria-hidden="true"
        />
        <span>{{ t('forms.save_for_later.action') }}</span>
      </button>
      <p
        v-if="savedLine && !open"
        class="px-3 text-xs text-neutral-500 dark:text-neutral-400"
        data-testid="save-for-later-saved-line"
      >
        {{ savedLine }}
      </p>
    </div>

    <div
      v-if="rendered"
      :id="panelId"
      ref="panel"
      class="overflow-hidden"
      role="region"
      :aria-labelledby="titleId"
      style="height: 0; opacity: 0"
    >
      <div
        ref="panelInner"
        class="pt-2 pb-1"
      >
        <div
          class="max-w-md rounded-2xl border border-neutral-200/80 bg-white/95 p-4 text-start shadow-sm backdrop-blur-sm sm:p-5 dark:border-neutral-700/70 dark:bg-neutral-900/90"
          :class="cardAlignClass"
          data-testid="save-for-later-panel"
          :data-phase="phase"
        >
          <!-- Sent: where the link went, and until when it works. -->
          <div v-if="phase === 'sent' && saveForLater.lastSaved.value">
            <div class="flex items-start gap-3">
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Icon
                  name="i-heroicons-envelope"
                  class="size-5"
                  aria-hidden="true"
                />
              </span>
              <div class="min-w-0 flex-1 space-y-1.5">
                <h3
                  :id="titleId"
                  ref="title"
                  tabindex="-1"
                  :aria-describedby="bodyId"
                  class="text-base font-semibold text-neutral-900 focus-visible:shadow-none focus-visible:outline-none dark:text-neutral-50"
                  data-testid="save-for-later-sent-title"
                >
                  {{ saveForLater.lastSaved.value.mailed ? t('forms.save_for_later.sent_title') : t('forms.save_for_later.updated_title') }}
                </h3>
                <p
                  :id="bodyId"
                  class="text-sm leading-6 text-neutral-700 dark:text-neutral-200"
                >
                  <i18n-t
                    :keypath="saveForLater.lastSaved.value.mailed ? 'forms.save_for_later.sent_body' : 'forms.save_for_later.updated_body'"
                    tag="span"
                  >
                    <template #email>
                      <bdi
                        dir="ltr"
                        class="font-medium break-words text-neutral-900 dark:text-neutral-50"
                        data-testid="save-for-later-sent-email"
                      >{{ saveForLater.lastSaved.value.email }}</bdi>
                    </template>
                    <template #date>
                      <span class="font-medium whitespace-nowrap">{{ linkUntil }}</span>
                    </template>
                  </i18n-t>
                </p>
                <p
                  v-if="saveForLater.lastSaved.value.mailed"
                  class="text-sm leading-6 text-neutral-500 dark:text-neutral-400"
                >
                  {{ t('forms.save_for_later.spam_hint') }}
                </p>
                <p
                  v-if="resent"
                  role="status"
                  class="text-sm font-medium text-emerald-700 dark:text-emerald-400"
                >
                  {{ t('forms.save_for_later.resent') }}
                </p>
              </div>
            </div>
            <div
              v-if="errorMessage"
              role="alert"
              class="mt-3 rounded-xl border px-3.5 py-3 text-sm leading-5"
              :class="errorToneClass"
              data-testid="save-for-later-error"
            >
              {{ errorMessage }}
            </div>
            <div class="mt-4 flex flex-wrap items-center gap-2">
              <UButton
                color="neutral"
                variant="outline"
                size="lg"
                class="min-h-11 px-5"
                :label="t('forms.save_for_later.continue')"
                data-testid="save-for-later-continue"
                @click="close()"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="lg"
                class="min-h-11"
                :loading="busy === 'resend'"
                :disabled="busy !== null"
                :label="t('forms.save_for_later.resend')"
                data-testid="save-for-later-resend"
                @click="resend"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="lg"
                class="min-h-11"
                :loading="busy === 'revoke'"
                :disabled="busy !== null"
                :label="t('forms.save_for_later.not_my_address')"
                data-testid="save-for-later-not-mine"
                @click="notMine"
              />
            </div>
          </div>

          <!-- Preview: the same action, nothing sent. -->
          <div v-else-if="phase === 'preview'">
            <div class="flex items-start gap-3">
              <span class="grid size-9 shrink-0 place-items-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                <Icon
                  name="i-heroicons-eye"
                  class="size-5"
                  aria-hidden="true"
                />
              </span>
              <div class="min-w-0 flex-1 space-y-1.5">
                <h3
                  :id="titleId"
                  ref="title"
                  tabindex="-1"
                  :aria-describedby="bodyId"
                  class="text-base font-semibold text-neutral-900 focus-visible:shadow-none focus-visible:outline-none dark:text-neutral-50"
                >
                  {{ t('forms.save_for_later.preview_title') }}
                </h3>
                <p
                  :id="bodyId"
                  class="text-sm leading-6 text-neutral-700 dark:text-neutral-200"
                >
                  {{ t('forms.save_for_later.preview_body') }}
                </p>
              </div>
            </div>
            <div class="mt-4 flex flex-wrap items-center gap-2">
              <UButton
                color="neutral"
                variant="outline"
                size="lg"
                class="min-h-11 px-5"
                :label="t('forms.save_for_later.continue')"
                @click="close()"
              />
            </div>
          </div>

          <!-- Compose: where to send the link. -->
          <div v-else>
            <h3
              :id="titleId"
              ref="title"
              tabindex="-1"
              class="text-base font-semibold text-neutral-900 focus-visible:shadow-none focus-visible:outline-none dark:text-neutral-50"
            >
              {{ t('forms.save_for_later.title') }}
            </h3>
            <p class="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-300">
              {{ t('forms.save_for_later.lead', { days: RESUME_LINK_DAYS }) }}
            </p>
            <p
              v-if="revokedNotice"
              role="status"
              class="mt-2 text-sm font-medium text-neutral-800 dark:text-neutral-100"
            >
              {{ t('forms.save_for_later.revoked') }}
            </p>
            <TextInput
              :id="inputId"
              class="mt-3"
              :form="emailForm"
              name="save_for_later_email"
              native-type="email"
              autocomplete="email"
              inputmode="email"
              autocapitalize="off"
              :spellcheck="false"
              :prevent-enter="true"
              :color="form.color"
              :label="t('forms.save_for_later.email_label')"
              :placeholder="t('forms.save_for_later.email_placeholder')"
              data-testid="save-for-later-email"
              @input-filled="send"
            />
            <ul class="mt-3 space-y-2 text-sm leading-5 text-neutral-600 dark:text-neutral-300">
              <li
                v-if="showsSignatureNote"
                class="flex items-start gap-2"
                data-testid="save-for-later-note-signature"
              >
                <Icon
                  name="i-heroicons-pencil-square"
                  class="mt-0.5 size-4 shrink-0 text-neutral-400 dark:text-neutral-500"
                  aria-hidden="true"
                />
                <span>{{ t('forms.save_for_later.note_signature') }}</span>
              </li>
              <li
                v-if="showsFilesNote"
                class="flex items-start gap-2"
                data-testid="save-for-later-note-files"
              >
                <Icon
                  name="i-heroicons-paper-clip"
                  class="mt-0.5 size-4 shrink-0 text-neutral-400 dark:text-neutral-500"
                  aria-hidden="true"
                />
                <span>{{ t('forms.save_for_later.note_files') }}</span>
              </li>
              <li class="flex items-start gap-2">
                <Icon
                  name="i-heroicons-eye"
                  class="mt-0.5 size-4 shrink-0 text-neutral-400 dark:text-neutral-500"
                  aria-hidden="true"
                />
                <span>{{ t('forms.save_for_later.note_owner') }}</span>
              </li>
            </ul>
            <div
              v-if="errorMessage"
              role="alert"
              class="mt-3 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-start"
              :class="errorToneClass"
              data-testid="save-for-later-error"
            >
              <Icon
                :name="failure?.key === 'rate_limited' ? 'i-heroicons-clock' : 'i-heroicons-exclamation-triangle'"
                class="mt-0.5 size-5 shrink-0"
                :class="errorIconClass"
                aria-hidden="true"
              />
              <p class="text-sm leading-5">
                {{ errorMessage }}
              </p>
            </div>
            <div class="mt-4 flex flex-wrap items-center gap-2">
              <UButton
                color="neutral"
                variant="outline"
                size="lg"
                class="min-h-11 px-5"
                :loading="busy === 'send'"
                :label="sendLabel"
                data-testid="save-for-later-send"
                @click="send"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="lg"
                class="min-h-11"
                :disabled="busy === 'send'"
                :label="t('forms.save_for_later.cancel')"
                @click="close()"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useForm } from '~/composables/useForm'
import { createSpring, prefersReducedMotion } from '~/lib/motion/spring.js'
import {
  RESUME_LINK_DAYS,
  emailFromAnswers,
  formHasSignature,
  formatClockTime,
  formatLinkDate,
  hasAnyAnswer,
  hasFileAnswer,
  isEmailAddress,
  isLongForm,
  saveForLaterMode,
} from '~/lib/forms/save-for-later.js'
import { submissionFailureKind } from '~/lib/forms/submission-revision.js'

/**
 * "שמירה והמשך אחר כך": a quiet action under the form's own buttons. It
 * opens in place, asks where to email a link back to the answers, and then
 * says where the link went and until when it works. The draft and the link
 * live on the server (useSaveForLater); this is only what the respondent
 * sees. docs/features/save-and-continue.mdx describes the whole flow.
 */
const props = defineProps({
  formManager: { type: Object, required: true },
  /** Where the action sits in its row: the renderer's own alignment. */
  align: { type: String, default: 'center' },
})

const { t, locale } = useI18n()

// Only the public page, filled by the respondent themself, offers it: an
// edit link, a prefill link and a bulk invite already know their response.
const allowedHere = inject('formy:save-for-later', computed(() => false))

const saveForLater = props.formManager.saveForLater
const form = computed(() => props.formManager.config.value)
const mode = computed(() => saveForLaterMode(form.value, props.formManager.mode?.value))
const answers = computed(() => props.formManager.form?.data?.() ?? {})
const pageCount = computed(() => props.formManager.structure?.value?.pageCount?.value ?? 1)

const open = ref(false)
const rendered = ref(false)
const phase = ref('compose')
const busy = ref(null)
const failure = ref(null)
const resent = ref(false)
const revokedNotice = ref(false)
// A server that refused (the plan or the owner's switch changed since the
// page loaded) hides the action once the respondent has read why.
const refused = ref(false)

const emailForm = useForm({ save_for_later_email: '' })

// Offered from the first step, so it never appears under the respondent's
// finger halfway through; a save with nothing in it yet says so.
const visible = computed(() => Boolean(saveForLater)
  && allowedHere.value === true
  && mode.value !== null
  && (!refused.value || open.value)
  && !props.formManager.state?.isSubmitted
  && isLongForm(form.value, pageCount.value))

const alignClass = computed(() => ({
  start: 'items-start',
  end: 'items-end',
}[props.align] ?? 'items-center'))
const cardAlignClass = computed(() => ({
  start: 'me-auto',
  end: 'ms-auto',
}[props.align] ?? 'mx-auto'))

const showsSignatureNote = computed(() => formHasSignature(form.value))
const showsFilesNote = computed(() => hasFileAnswer(form.value, answers.value))
const linkUntil = computed(() => formatLinkDate(saveForLater.lastSaved.value?.expires_at, locale.value))
const savedLine = computed(() => {
  const time = formatClockTime(saveForLater.lastSaved.value?.saved_at, locale.value)
  if (!time) return ''
  // Keeping the link current failed: the link opens the answers as they were.
  return saveForLater.behind?.value
    ? t('forms.save_for_later.saved_line_behind', { time })
    : t('forms.save_for_later.saved_line', { time })
})
const sendLabel = computed(() => {
  if (busy.value === 'send') return t('forms.save_for_later.sending')
  const saved = saveForLater.lastSaved.value?.email
  return saved && saved.toLowerCase() === emailForm.save_for_later_email.trim().toLowerCase()
    ? t('forms.save_for_later.update')
    : t('forms.save_for_later.send')
})

const errorMessage = computed(() => {
  const value = failure.value
  if (!value) return ''
  if (value.key === 'rate_limited') return t('forms.save_for_later.errors.rate_limited', value.minutes)
  return t(`forms.save_for_later.${value.key}`)
})
// A limit is a wait, not a fault: amber, with a clock.
const errorToneClass = computed(() => (failure.value?.key === 'rate_limited'
  ? 'border-amber-200 bg-amber-50/80 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100'
  : 'border-red-200 bg-red-50/80 text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-100'))
const errorIconClass = computed(() => (failure.value?.key === 'rate_limited'
  ? 'text-amber-600 dark:text-amber-400'
  : 'text-red-600 dark:text-red-400'))

const uid = useId()
const panelId = `save-later-panel-${uid}`
const titleId = `save-later-title-${uid}`
const bodyId = `save-later-body-${uid}`
const inputId = `save-later-email-${uid}`

const trigger = ref(null)
const panel = ref(null)
const panelInner = ref(null)
const title = ref(null)

// The panel's height and opacity ride one critically damped spring: no
// overshoot, and a press that reverses it mid-way carries on from where it
// is. With reduced motion it lands at once. The content is measured when a
// move starts, not on every frame.
let fullHeight = 0
const measure = () => {
  fullHeight = panelInner.value?.offsetHeight ?? fullHeight
}
const spring = createSpring({
  value: 0,
  stiffness: 520,
  onUpdate: (progress) => {
    const el = panel.value
    if (!el) return
    const p = Math.min(1, Math.max(0, progress))
    el.style.height = open.value && p >= 1 ? '' : `${p * fullHeight}px`
    el.style.opacity = String(p)
  },
  onRest: (progress) => {
    if (progress <= 0 && !open.value) {
      rendered.value = false
      return
    }
    if (progress >= 1 && open.value && panel.value) {
      panel.value.style.height = ''
      revealPanel()
    }
  },
})

const revealPanel = () => {
  const el = panel.value
  if (!el?.getBoundingClientRect) return
  const { bottom } = el.getBoundingClientRect()
  if (bottom > (window.innerHeight || 0)) {
    el.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }
}

const focusInput = () => {
  document.getElementById(inputId)?.focus({ preventScroll: true })
}

const focusTitle = () => {
  title.value?.focus?.({ preventScroll: true })
}

const prefillEmail = () => {
  if (emailForm.save_for_later_email.trim() !== '') return
  emailForm.save_for_later_email = saveForLater.lastSaved.value?.email || emailFromAnswers(form.value, answers.value)
}

const show = async () => {
  open.value = true
  if (saveForLater.panelOpen) saveForLater.panelOpen.value = true
  phase.value = 'compose'
  failure.value = null
  resent.value = false
  revokedNotice.value = false
  emailForm.errors.clear()
  prefillEmail()
  const wasRendered = rendered.value
  rendered.value = true
  await nextTick()
  measure()
  if (!wasRendered) spring.set(0)
  spring.to(1)
  if (emailForm.save_for_later_email.trim() === '') focusInput()
  else focusTitle()
}

const close = ({ restoreFocus = true } = {}) => {
  if (!open.value) return
  const el = panel.value
  measure()
  if (el && el.style.height === '') el.style.height = `${el.offsetHeight}px`
  open.value = false
  if (saveForLater.panelOpen) saveForLater.panelOpen.value = false
  spring.to(0)
  if (restoreFocus) nextTick(() => trigger.value?.focus?.({ preventScroll: true }))
}

const toggle = () => (open.value ? close() : show())

const onEscape = () => {
  if (open.value) close()
}

const statusOf = error => error?.response?.status ?? error?.status ?? error?.statusCode ?? null
const dataOf = error => error?.data ?? error?.response?._data ?? null

const minutesUntilRetry = (error) => {
  const data = dataOf(error)
  const header = Number(error?.response?.headers?.get?.('Retry-After'))
  const seconds = Number(data?.retry_after) || (Number.isFinite(header) ? header : 0) || 60
  return Math.max(1, Math.ceil(seconds / 60))
}

/** What a refused save says to the respondent. Their answers are always kept. */
const describeFailure = (error) => {
  const code = error?.code ?? dataOf(error)?.code
  const status = statusOf(error)
  if (code === 'uploads_in_progress') return { key: 'errors.uploading' }
  if (status === 429) return { key: 'rate_limited', minutes: minutesUntilRetry(error) }
  if (status === 403 || code === 'save_for_later_unavailable') return { key: 'errors.unavailable', refused: true }
  if (code === 'save_for_later_empty') return { key: 'errors.empty' }
  if (status === 422 && dataOf(error)?.errors?.['save_for_later.email']) return { key: 'errors.email_invalid', field: true }
  if (status === 412 || code === 'form_revision_conflict') return { key: 'errors.form_changed' }
  const kind = submissionFailureKind(error)
  if (kind === 'conflict') return { key: 'errors.conflict' }
  if (kind === 'unconfirmed') return { key: 'errors.network' }
  return { key: 'errors.rejected' }
}

const send = async () => {
  if (busy.value !== null) return
  failure.value = null
  resent.value = false
  emailForm.errors.clear()
  const email = emailForm.save_for_later_email.trim()
  if (!isEmailAddress(email)) {
    emailForm.errors.set('save_for_later_email', t('forms.save_for_later.errors.email_invalid'))
    focusInput()
    return
  }
  if (!hasAnyAnswer(form.value, answers.value)) {
    failure.value = { key: 'errors.empty' }
    return
  }
  if (mode.value === 'preview') {
    phase.value = 'preview'
    await nextTick()
    focusTitle()
    return
  }
  busy.value = 'send'
  revokedNotice.value = false
  try {
    await saveForLater.save({ email, locale: locale.value })
    phase.value = 'sent'
    await nextTick()
    focusTitle()
  } catch (error) {
    if (error?.code === 'save_for_later_busy') return
    const described = describeFailure(error)
    if (described.field) {
      emailForm.errors.set('save_for_later_email', t(`forms.save_for_later.${described.key}`))
      focusInput()
      return
    }
    failure.value = described
    if (described.refused) refused.value = true
  } finally {
    busy.value = null
  }
}

const resend = async () => {
  const email = saveForLater.lastSaved.value?.email
  if (!email || busy.value !== null) return
  busy.value = 'resend'
  failure.value = null
  resent.value = false
  try {
    const result = await saveForLater.save({ email, locale: locale.value, resend: true })
    resent.value = result?.mailed === true
  } catch (error) {
    if (error?.code !== 'save_for_later_busy') {
      const described = describeFailure(error)
      failure.value = described
      if (described.refused) refused.value = true
    }
  } finally {
    busy.value = null
  }
}

const notMine = async () => {
  if (busy.value !== null) return
  busy.value = 'revoke'
  failure.value = null
  try {
    await saveForLater.revoke()
    emailForm.save_for_later_email = ''
    emailForm.errors.clear()
    phase.value = 'compose'
    revokedNotice.value = true
    await nextTick()
    focusInput()
  } catch {
    failure.value = { key: 'revoke_failed' }
  } finally {
    busy.value = null
  }
}

watch(() => emailForm.save_for_later_email, () => {
  if (emailForm.errors.has('save_for_later_email')) emailForm.errors.clear('save_for_later_email')
})

// The answers were sent, or the form stopped offering it: a panel left open
// closes with nothing in it.
watch(visible, (now) => {
  if (!now && open.value) close({ restoreFocus: false })
})

// A step's own content changed height under an open panel (an error, the
// sent state): it follows at once rather than clipping.
watch([phase, failure, revokedNotice, resent], () => {
  if (open.value && panel.value && spring.value >= 1) panel.value.style.height = ''
})

onBeforeUnmount(() => {
  spring.stop()
  if (open.value && saveForLater.panelOpen) saveForLater.panelOpen.value = false
})
</script>
