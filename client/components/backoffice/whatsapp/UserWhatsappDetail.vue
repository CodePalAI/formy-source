<template>
  <section
    class="border-t border-neutral-200 pt-4 dark:border-neutral-800"
    data-testid="user-detail-whatsapp"
  >
    <h3 class="mb-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
      {{ t('admin.backoffice.whatsapp.user.whatsapp_title') }}
    </h3>
    <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      <div class="flex items-start justify-between gap-2">
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.whatsapp.user.detail_phone') }}
        </dt>
        <dd class="min-w-0 text-end">
          <template v-if="user.phone">
            <span class="flex items-center justify-end gap-1">
              <a
                :href="whatsappLink(user.phone)"
                target="_blank"
                rel="noopener noreferrer"
                dir="ltr"
                class="font-mono tabular-nums text-primary-600 hover:underline dark:text-primary-400"
                :aria-label="`${t('admin.backoffice.whatsapp.user.phone_whatsapp')}: ${phoneText}`"
                data-testid="user-detail-phone"
              >{{ phoneText }}</a>
              <UButton
                icon="i-heroicons-clipboard-document"
                color="neutral"
                variant="ghost"
                size="xs"
                class="shrink-0"
                :aria-label="t('admin.backoffice.whatsapp.user.phone_copy')"
                @click="copyPhone"
              />
            </span>
            <span
              v-if="addedLine"
              class="block text-xs text-neutral-500"
            >{{ addedLine }}</span>
          </template>
          <span
            v-else
            class="text-neutral-400"
          >{{ t('admin.backoffice.whatsapp.user.detail_phone_none') }}</span>
        </dd>
      </div>

      <div
        v-if="user.signup_intent"
        class="flex items-start justify-between gap-2"
      >
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.whatsapp.user.signup_intent') }}
        </dt>
        <dd class="min-w-0 text-end text-neutral-800 dark:text-neutral-100">
          {{ intentLabel(user.signup_intent) }}
          <span
            v-if="user.signup_template_slug"
            class="block truncate font-mono text-xs text-neutral-500"
            dir="ltr"
          >{{ user.signup_template_slug }}</span>
        </dd>
      </div>

      <template v-if="whatsapp">
        <div class="flex items-start justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.whatsapp.user.consent') }}
          </dt>
          <dd
            class="min-w-0 text-end"
            data-testid="user-detail-whatsapp-consent"
          >
            <span
              v-if="!consent"
              class="text-neutral-400"
            >{{ t('admin.backoffice.whatsapp.user.consent_none') }}</span>
            <template v-else>
              <span class="block text-neutral-800 dark:text-neutral-100">{{ absoluteTime(consent.granted_at) }}</span>
              <span class="block text-xs text-neutral-500">
                <bdi class="font-mono">{{ consent.notice_version }}</bdi> · {{ sourceLabel(consent.source) }}
              </span>
              <span
                v-if="consent.sms"
                class="block text-xs text-neutral-500"
                data-testid="user-detail-whatsapp-consent-sms"
              >{{ t('admin.backoffice.whatsapp.user.consent_sms') }}</span>
              <span
                v-if="!consent.active"
                class="block text-xs text-amber-700 dark:text-amber-300"
              >{{ t('admin.backoffice.whatsapp.user.consent_revoked', { reason: reasonLabel(consent.revoked_reason) }) }}</span>
            </template>
          </dd>
        </div>

        <div class="flex items-start justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.whatsapp.user.opt_out') }}
          </dt>
          <dd
            class="min-w-0 text-end"
            data-testid="user-detail-whatsapp-opt-out"
          >
            <UBadge
              v-if="whatsapp.opted_out"
              color="warning"
              variant="subtle"
              size="sm"
            >
              {{ t('admin.backoffice.whatsapp.user.opted_out', { time: whatsapp.opted_out_at ? absoluteTime(whatsapp.opted_out_at) : '' }).trim() }}
            </UBadge>
            <span
              v-else
              class="text-neutral-800 dark:text-neutral-100"
            >{{ t('admin.backoffice.whatsapp.user.not_opted_out') }}</span>
          </dd>
        </div>

        <div class="flex items-start justify-between gap-2">
          <dt class="shrink-0 text-neutral-500">
            {{ t('admin.backoffice.whatsapp.user.welcome') }}
          </dt>
          <dd
            class="min-w-0 text-end"
            data-testid="user-detail-whatsapp-welcome"
          >
            <span
              v-if="!welcome"
              class="text-neutral-400"
            >{{ t('admin.backoffice.whatsapp.user.welcome_none') }}</span>
            <template v-else>
              <UBadge
                :color="welcomeState.color"
                variant="subtle"
                size="sm"
              >
                {{ welcomeState.label }}
              </UBadge>
              <span
                v-if="welcome.skip_reason"
                class="block text-xs text-neutral-500"
              >{{ reasonLabel(welcome.skip_reason) }}</span>
              <time
                v-if="welcome.sent_at || welcome.due_at"
                :datetime="welcome.sent_at || welcome.due_at"
                class="block text-xs tabular-nums text-neutral-500"
              >{{ absoluteTime(welcome.sent_at || welcome.due_at) }}</time>
              <span
                v-if="smsWelcome"
                class="mt-1.5 block"
                data-testid="user-detail-whatsapp-sms"
              >
                <UBadge
                  :color="smsWelcome.color"
                  variant="subtle"
                  size="sm"
                  icon="i-heroicons-chat-bubble-bottom-center-text"
                >
                  {{ known('admin.backoffice.whatsapp.sms.', smsWelcome.value) }}
                </UBadge>
                <span
                  v-if="smsWelcome.reason"
                  class="block text-xs text-neutral-500"
                >{{ known('admin.backoffice.whatsapp.sms_reason.', smsWelcome.reason) }}</span>
                <time
                  v-if="welcome.sms_sent_at"
                  :datetime="welcome.sms_sent_at"
                  class="block text-xs tabular-nums text-neutral-500"
                >{{ absoluteTime(welcome.sms_sent_at) }}</time>
              </span>
            </template>
          </dd>
        </div>
      </template>
    </dl>
  </section>
</template>

<script setup>
/**
 * The account's mobile number and WhatsApp standing, inside the users
 * console's detail panel: the number (open it in WhatsApp or copy it), when
 * and where it was given, the notice its permission came from, whether the
 * number replied "הסר", and what became of its one welcome.
 *
 * The WhatsApp half comes only with the single-account read (`whatsapp` is
 * null on list rows), so the directory never pays for it per row.
 */
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { rowState, smsState, whatsappLink } from '~/lib/backoffice/whatsapp-welcome.js'

const props = defineProps({
  user: { type: Object, required: true },
})

const { t, te, locale } = useI18n()
const alert = useAlert()

const whatsapp = computed(() => props.user.whatsapp || null)
const consent = computed(() => whatsapp.value?.consent || null)
const welcome = computed(() => whatsapp.value?.welcome || null)
const phoneText = computed(() => props.user.phone_display || props.user.phone || '')

function absoluteTime(value) {
  return value ? formatAbsolute(value, { locale: locale.value || 'he' }) : ''
}

// A value the console has no label for (a reason added on the server first)
// is shown as its code rather than as a raw translation key.
function known(prefix, value) {
  return value && te(`${prefix}${value}`) ? t(`${prefix}${value}`) : value || ''
}

const intentLabel = (intent) => known('admin.backoffice.whatsapp.intent.', intent)
const sourceLabel = (source) => known('admin.backoffice.whatsapp.source.', source)
const reasonLabel = (reason) => known('admin.backoffice.whatsapp.reason.', reason)

const addedLine = computed(() => {
  if (!props.user.phone_added_at) return ''
  const time = absoluteTime(props.user.phone_added_at)
  const source = props.user.phone_source ? known('admin.backoffice.whatsapp.source.', props.user.phone_source) : ''

  return source
    ? t('admin.backoffice.whatsapp.user.phone_added', { time, source })
    : t('admin.backoffice.whatsapp.user.phone_added_time', { time })
})

const welcomeState = computed(() => {
  const state = rowState({ status: welcome.value?.status, delivery: { status: welcome.value?.delivery_status } })
  const group = state.kind === 'delivery' ? 'delivery' : 'status'

  return { color: state.color, label: known(`admin.backoffice.whatsapp.${group}.`, state.value) }
})

const smsWelcome = computed(() => smsState({ status: welcome.value?.sms_status, reason: welcome.value?.sms_reason }))

function copyPhone() {
  if (!import.meta.client || !navigator.clipboard || !props.user.phone) {
    alert.error(t('admin.backoffice.whatsapp.user.phone_copy_failed'))
    return
  }
  navigator.clipboard.writeText(props.user.phone)
    .then(() => alert.success(t('admin.backoffice.whatsapp.user.phone_copied')))
    .catch(() => alert.error(t('admin.backoffice.whatsapp.user.phone_copy_failed')))
}
</script>
