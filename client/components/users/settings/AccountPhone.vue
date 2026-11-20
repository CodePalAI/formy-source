<template>
  <section
    v-if="visible"
    class="surface-panel-soft space-y-4 rounded-xl border border-ink-100/90 p-5 sm:p-6"
    aria-labelledby="account-phone-title"
  >
    <div>
      <h3
        id="account-phone-title"
        class="text-lg font-medium text-ink-900"
      >
        {{ t('settings.phone.title') }}
      </h3>
      <p class="mt-1 text-sm text-ink-500">
        {{ t('settings.phone.description') }}
      </p>
    </div>

    <form
      class="max-w-sm space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <AuthPhoneField
        ref="field"
        v-model="draft"
        name="phone"
        :label="t('settings.phone.label')"
        :placeholder="t('settings.phone.placeholder')"
        :required="required"
        :disabled="busy"
        :notice="noticeText"
        :error="error"
        @update:model-value="error = ''"
      />
      <p
        v-if="required && savedPhone"
        class="text-xs leading-5 text-ink-500"
      >
        {{ t('settings.phone.required_note') }}
      </p>

      <div class="flex flex-col gap-2 sm:flex-row">
        <UButton
          type="submit"
          class="min-h-11 w-full justify-center sm:w-auto"
          color="primary"
          :loading="saving"
          :disabled="removing || !changed"
        >
          {{ t('settings.phone.save') }}
        </UButton>
        <UButton
          v-if="removable"
          type="button"
          class="min-h-11 w-full justify-center sm:w-auto"
          color="neutral"
          variant="ghost"
          :loading="removing"
          :disabled="saving"
          @click="confirmRemove"
        >
          {{ t('settings.phone.remove') }}
        </UButton>
      </div>
    </form>
  </section>
</template>

<script setup>
/**
 * The account's mobile number on the settings page.
 *
 * Shown once sign-up asks for a number (`auth.registration_phone` is not
 * `off`), and always to an account that already has one, so it can be fixed
 * or removed. It goes through POST /user/phone like the sign-up phone step;
 * the server parses and judges the number and answers with GET /user's JSON.
 * The notice under the field is the one the server records; see
 * `lib/account-phone.js` for when it is the WhatsApp welcome one.
 */
import { authApi } from '~/api/auth'
import AuthPhoneField from '~/components/pages/auth/components/AuthPhoneField.vue'
import { accountPhoneNotice, canRemoveAccountPhone, showsAccountPhone } from '~/lib/account-phone.js'
import { noticeTextKey } from '~/lib/auth/welcome-notice.js'
import { readableMessage, readableServerMessage } from '~/lib/server-message.js'

const { t, locale } = useI18n()
const alert = useAlert()
const auth = useAuth()
const { data: user } = auth.user()

const phoneMode = useFeatureFlagRef('auth.registration_phone', 'off')
const welcomeLive = useFeatureFlagRef('auth.whatsapp_welcome', false)
const smsFallback = useFeatureFlagRef('auth.welcome_sms_fallback', false)

// The number to send: E.164 once it parses (AuthPhoneField's model), so it
// compares directly with the saved one.
const field = ref(null)
const draft = ref('')
const error = ref('')
const saving = ref(false)
const removing = ref(false)

const savedPhone = computed(() => user.value?.phone || null)
const required = computed(() => phoneMode.value === 'required')
const visible = computed(() => showsAccountPhone(user.value, phoneMode.value))
const removable = computed(() => canRemoveAccountPhone(user.value, phoneMode.value))
const busy = computed(() => saving.value || removing.value)
const changed = computed(() => draft.value !== '' && draft.value !== (user.value?.phone || ''))

const noticeVersion = computed(() => accountPhoneNotice(user.value, welcomeLive.value, smsFallback.value))
const noticeText = computed(() => t(noticeTextKey(noticeVersion.value)))

watch(() => user.value?.phone, (phone) => {
  draft.value = phone || ''
}, { immediate: true })

const failure = (err) => {
  const status = err?.status ?? err?.statusCode ?? err?.response?.status
  if (status === 429) return t('settings.phone.throttled')

  return readableMessage(err?.data?.errors?.phone?.[0], { locale: locale.value })
    || readableServerMessage(err, { locale: locale.value })
    || t('settings.phone.failed')
}

const submit = (phone) => authApi.user.savePhone(phone, noticeVersion.value)
  .then((updated) => {
    // Every reader of the user, the welcome preview included, follows the
    // refetch; the field shows the saved number straight away.
    auth.invalidateUser()
    draft.value = updated?.phone || ''
    error.value = ''
    alert.success(t(phone ? 'settings.phone.saved' : 'settings.phone.removed'))
  })
  .catch((err) => {
    error.value = failure(err)
  })

const save = () => {
  if (busy.value || !changed.value) return
  // The field names a malformed number itself; the server judges the rest.
  if (field.value && !field.value.validate({ required: true })) return
  saving.value = true
  submit(draft.value)
    .finally(() => {
      saving.value = false
    })
}

const remove = () => {
  removing.value = true
  submit(null)
    .finally(() => {
      removing.value = false
    })
}

const confirmRemove = () => {
  alert.confirm(t('settings.phone.remove_confirm'), remove)
}
</script>
