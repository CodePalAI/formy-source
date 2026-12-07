<template>
  <section
    v-if="visible"
    class="rounded-2xl border border-ink-100/80 bg-white p-4 shadow-sm sm:p-5"
    aria-labelledby="share-phone-ask-title"
    data-testid="share-phone-ask"
  >
    <div class="flex items-start gap-3">
      <UIcon name="i-heroicons-device-phone-mobile" class="mt-0.5 size-5 shrink-0 text-ink-500" aria-hidden="true" />
      <div class="min-w-0 flex-1">
        <h2 id="share-phone-ask-title" class="text-sm font-semibold text-ink-900">
          {{ t('forms.share.phone_ask.title') }}
        </h2>
        <p class="mt-0.5 text-sm text-ink-600">
          {{ t('forms.share.phone_ask.body') }}
        </p>

        <form class="mt-3 max-w-sm space-y-3" novalidate @submit.prevent="save">
          <AuthPhoneField
            ref="field"
            v-model="draft"
            name="phone"
            :required="false"
            :notice="noticeText"
            :error="error"
            :disabled="saving"
            compact
            enterkeyhint="done"
            @update:model-value="error = ''"
          />
          <div class="flex flex-col gap-2 sm:flex-row">
            <UButton
              type="submit"
              class="min-h-11 w-full justify-center sm:w-auto"
              color="primary"
              :loading="saving"
              :disabled="!draft"
              data-testid="share-phone-ask-save"
            >
              {{ t('forms.share.phone_ask.save') }}
            </UButton>
            <UButton
              type="button"
              class="min-h-11 w-full justify-center sm:w-auto"
              color="neutral"
              variant="ghost"
              :disabled="saving"
              data-testid="share-phone-ask-dismiss"
              @click="dismiss"
            >
              {{ t('forms.share.phone_ask.later') }}
            </UButton>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * Asks for a mobile number once a form is live, where the account has
 * something to show for it, instead of at sign-up.
 *
 * Only while sign-up treats the number as optional (`auth.registration_phone`
 * is `optional`) and the account has none. "Not now" hides it for good on
 * this browser. The reason under the field is the notice the server records
 * with the number (see `lib/account-phone.js`), so it says what will really
 * happen with it.
 */
import { authApi } from '~/api/auth'
import AuthPhoneField from '~/components/pages/auth/components/AuthPhoneField.vue'
import { accountPhoneNotice } from '~/lib/account-phone.js'
import { noticeTextKey } from '~/lib/auth/welcome-notice.js'
import { readableMessage, readableServerMessage } from '~/lib/server-message.js'

const { t, locale } = useI18n()
const alert = useAlert()
const auth = useAuth()
const { data: user } = auth.user()

const phoneMode = useFeatureFlagRef('auth.registration_phone', 'off')
const welcomeLive = useFeatureFlagRef('auth.whatsapp_welcome', false)
const smsFallback = useFeatureFlagRef('auth.welcome_sms_fallback', false)

const field = ref(null)
const draft = ref('')
const error = ref('')
const saving = ref(false)
const dismissed = ref(true)

const storageKey = computed(() => (user.value?.id ? `formy:share-phone-ask:${user.value.id}` : null))

onMounted(() => {
  try {
    dismissed.value = Boolean(storageKey.value && window.localStorage.getItem(storageKey.value))
  } catch {
    dismissed.value = false
  }
})

watch(storageKey, (key) => {
  if (!key || !import.meta.client) return
  try {
    dismissed.value = Boolean(window.localStorage.getItem(key))
  } catch {
    dismissed.value = false
  }
})

const visible = computed(() => Boolean(user.value)
  && !user.value.phone
  && phoneMode.value === 'optional'
  && !dismissed.value)

const noticeVersion = computed(() => accountPhoneNotice(user.value, welcomeLive.value, smsFallback.value))
const noticeText = computed(() => t(noticeTextKey(noticeVersion.value)))

const remember = () => {
  dismissed.value = true
  try {
    if (storageKey.value) window.localStorage.setItem(storageKey.value, '1')
  } catch {
    // Private mode: it comes back next visit, which is harmless.
  }
}

const dismiss = () => remember()

const save = () => {
  if (saving.value || !draft.value) return
  if (field.value && !field.value.validate({ required: true })) return
  saving.value = true
  authApi.user.savePhone(draft.value, noticeVersion.value)
    .then(() => {
      auth.invalidateUser()
      remember()
      alert.success(t('forms.share.phone_ask.saved'))
    })
    .catch((err) => {
      const status = err?.status ?? err?.statusCode ?? err?.response?.status
      error.value = status === 429
        ? t('settings.phone.throttled')
        : readableMessage(err?.data?.errors?.phone?.[0], { locale: locale.value })
          || readableServerMessage(err, { locale: locale.value })
          || t('settings.phone.failed')
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
