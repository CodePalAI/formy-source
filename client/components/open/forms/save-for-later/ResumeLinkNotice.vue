<template>
  <div
    v-if="notice"
    class="w-full"
    data-testid="resume-link-notice"
    :data-status="notice.status"
  >
    <!--
      One region for the calm statuses, there from the first moment, so the
      draft coming back is announced as a change rather than lost in a new
      element. Drafts that did not open are alerts of their own.
    -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
      data-testid="resume-link-live"
    >
      {{ liveText }}
    </p>
    <UAlert
      v-if="notice.status === 'loading'"
      color="neutral"
      variant="subtle"
      :title="t('forms.resume_link.loading')"
      aria-hidden="true"
    >
      <template #leading>
        <Icon
          name="i-heroicons-arrow-path"
          class="size-5 shrink-0 animate-spin text-neutral-500 motion-reduce:animate-none dark:text-neutral-400"
          aria-hidden="true"
        />
      </template>
    </UAlert>

    <UAlert
      v-else-if="notice.status === 'open'"
      color="neutral"
      variant="subtle"
      icon="i-heroicons-bookmark"
      :title="openTitle"
      :close="closeButton"
      @update:open="close"
    >
      <template #description>
        <div class="space-y-1.5">
          <p>
            {{ openBody }}
          </p>
          <p v-if="notice.formChanged">
            {{ t('forms.resume_link.form_changed') }}
          </p>
          <p
            v-if="notice.hasSignature"
            class="flex items-start gap-1.5"
          >
            <Icon
              name="i-heroicons-pencil-square"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ t('forms.resume_link.sign_again') }}</span>
          </p>
          <p
            v-if="untilDate"
            class="text-neutral-600 dark:text-neutral-300"
          >
            {{ t('forms.resume_link.until', { date: untilDate }) }}
          </p>
          <p
            role="status"
            aria-live="polite"
            class="font-medium empty:hidden"
          >{{ switchedText }}</p>
        </div>
      </template>
      <template
        v-if="notice.other"
        #actions
      >
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          :label="notice.other.source === 'link' ? t('forms.resume_link.use_link') : t('forms.resume_link.use_device')"
          data-testid="resume-link-switch"
          @click="emit('switch')"
        />
      </template>
    </UAlert>

    <UAlert
      v-else
      :color="tone.color"
      variant="subtle"
      :icon="tone.icon"
      :title="t(`forms.resume_link.${tone.key}_title`)"
      :close="closeButton"
      :role="tone.urgent ? 'alert' : 'status'"
      @update:open="close"
    >
      <template #description>
        <p>{{ endedText }}</p>
      </template>
      <template
        v-if="tone.retry"
        #actions
      >
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          :label="t('forms.resume_link.retry')"
          data-testid="resume-link-retry"
          @click="emit('retry')"
        />
      </template>
    </UAlert>
  </div>
</template>

<script setup>
import { formatLinkDate, formatSavedMoment } from '~/lib/forms/save-for-later.js'

/**
 * What a resume link ("שמירה והמשך אחר כך") did when the page opened from
 * it: the draft is back, or why it could not be. Rendered only in the
 * browser, after the link was read from the address.
 */
const props = defineProps({
  notice: { type: Object, default: null },
})

const emit = defineEmits(['retry', 'dismiss', 'switch'])

const { t, locale } = useI18n()

const savedMoment = computed(() => formatSavedMoment(props.notice?.savedAt, locale.value))
const untilDate = computed(() => formatLinkDate(props.notice?.expiresAt, locale.value))

// An edit since the save starts the respondent on the first step, so the
// title says the answers are back rather than "where you left off".
const openTitle = computed(() => (props.notice?.formChanged
  ? t('forms.resume_link.open_title_changed')
  : t('forms.resume_link.open_title')))
const openBody = computed(() => (props.notice?.use === 'device'
  ? t('forms.resume_link.device_body', { date: savedMoment.value })
  : t('forms.resume_link.open_body', { date: savedMoment.value })))

const liveText = computed(() => {
  const status = props.notice?.status
  if (status === 'loading') return t('forms.resume_link.loading')
  if (status === 'open') return `${openTitle.value}. ${openBody.value}`
  return ''
})

// A full-size target, pulled back into the corner it sits in.
const closeButton = computed(() => ({
  'aria-label': t('forms.resume_link.dismiss'),
  class: '-my-2.5 -me-2.5 min-h-11 min-w-11 justify-center',
}))

const switchedText = computed(() => {
  const switched = props.notice?.switched
  if (switched === 'link') return t('forms.resume_link.switched_link')
  if (switched === 'device') return t('forms.resume_link.switched_device')
  return ''
})

// `urgent`: the draft did not open, and the page now shows an empty form;
// that is announced at once. The rest are calm statuses.
const TONES = {
  expired: { key: 'expired', color: 'warning', icon: 'i-heroicons-clock', urgent: true },
  replaced: { key: 'replaced', color: 'neutral', icon: 'i-heroicons-envelope', urgent: true },
  revoked: { key: 'revoked', color: 'neutral', icon: 'i-heroicons-link-slash', urgent: true },
  completed: { key: 'completed', color: 'success', icon: 'i-heroicons-check-circle' },
  unavailable: { key: 'unavailable', color: 'neutral', icon: 'i-heroicons-information-circle', urgent: true },
  not_found: { key: 'not_found', color: 'warning', icon: 'i-heroicons-link-slash', urgent: true },
  rate_limited: { key: 'error', color: 'warning', icon: 'i-heroicons-clock', retry: true, urgent: true },
  error: { key: 'error', color: 'error', icon: 'i-heroicons-exclamation-triangle', retry: true, urgent: true },
}
const tone = computed(() => TONES[props.notice?.status] ?? TONES.error)

const endedText = computed(() => {
  const status = props.notice?.status
  if (status === 'expired') {
    const date = formatLinkDate(props.notice?.expiredAt, locale.value)
    return date ? t('forms.resume_link.expired_body', { date }) : t('forms.resume_link.expired_body_plain')
  }
  if (status === 'rate_limited') return t('forms.resume_link.rate_limited_body')
  return t(`forms.resume_link.${tone.value.key}_body`)
})

function close(open) {
  if (open === false) emit('dismiss')
}
</script>
