<template>
  <VForm size="sm">
    <div class="space-y-5">
      <SettingsTabHeader
        :description="$t('editor.form_settings.security.description')"
      />

      <SettingsSection
        icon="i-heroicons-key"
        :title="$t('editor.form_settings.security.access_section')"
        :description="$t('editor.form_settings.security.access_section_desc')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="form.password ? $t('editor.form_settings.security.status_protected') : $t('editor.form_settings.security.status_unprotected')"
            :icon="form.password ? 'i-heroicons-lock-closed' : 'i-heroicons-lock-open'"
            :tone="form.password ? 'active' : 'neutral'"
          />
        </template>

        <TextInput
          name="password"
          :form="form"
          dir="ltr"
          class="max-w-xs"
          :label="$t('editor.form_settings.security.form_password')"
          :placeholder="$t('editor.form_settings.security.form_password_placeholder')"
          :help="$t('editor.form_settings.security.form_password_help')"
          wrapper-class="mb-0"
        />
      </SettingsSection>

      <SettingsSection
        icon="i-heroicons-calendar-days"
        :title="$t('editor.form_settings.security.availability_section')"
        :description="$t('editor.form_settings.security.availability_section_desc')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="availabilityStatus.label"
            :icon="availabilityStatus.icon"
            :tone="availabilityStatus.tone"
          />
        </template>

        <DateInput
          :with-time="true"
          name="closes_at"
          class="max-w-xs"
          :form="form"
          :label="$t('editor.form_settings.security.closing_date')"
          :help="$t('editor.form_settings.security.closing_date_help')"
          :required="false"
        />

        <SettingsReveal :show="isClosing">
          <RichTextAreaInput
            name="closed_text"
            :form="form"
            :allow-fullscreen="true"
            :label="$t('editor.form_settings.security.closed_form_text')"
            :help="$t('editor.form_settings.security.closed_form_help')"
            :required="false"
            wrapper-class="mb-0"
          />
        </SettingsReveal>

        <TextInput
          name="max_submissions_count"
          native-type="number"
          :min="1"
          :form="form"
          :label="$t('editor.form_settings.security.max_submissions')"
          :placeholder="$t('editor.form_settings.security.max_submissions_placeholder')"
          class="max-w-xs"
          :help="$t('editor.form_settings.security.max_submissions_help')"
          :required="false"
        />

        <SettingsReveal :show="hasSubmissionLimit">
          <RichTextAreaInput
            wrapper-class="mb-0"
            :allow-fullscreen="true"
            name="max_submissions_reached_text"
            :form="form"
            :label="$t('editor.form_settings.security.max_reached_text')"
            :help="$t('editor.form_settings.security.max_reached_help')"
            :required="false"
          />
        </SettingsReveal>
      </SettingsSection>

      <SettingsSection
        v-if="hasCaptcha"
        icon="i-heroicons-shield-check"
        :title="$t('editor.form_settings.security.security_heading')"
        :description="$t('editor.form_settings.security.security_description')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="form.use_captcha ? $t('editor.form_settings.security.status_captcha_on') : $t('editor.form_settings.security.status_captcha_off')"
            :icon="form.use_captcha ? 'i-heroicons-shield-check' : 'i-heroicons-shield-exclamation'"
            :tone="form.use_captcha ? 'active' : 'neutral'"
          />
        </template>

        <ToggleSwitchInput
          name="use_captcha"
          :form="form"
          :label="$t('editor.form_settings.security.bot_protection')"
          :help="$t('editor.form_settings.security.bot_protection_help')"
          wrapper-class="mb-0"
        />

        <SettingsReveal :show="!!form.use_captcha">
          <FlatSelectInput
            name="captcha_provider"
            :form="form"
            :options="captchaOptions"
            class="max-w-xs"
            :label="$t('editor.form_settings.security.captcha_provider')"
            wrapper-class="mb-0"
          />
        </SettingsReveal>
      </SettingsSection>
    </div>
  </VForm>
</template>

<script setup>
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import SettingsStatusBadge from './settings/SettingsStatusBadge.vue'
import SettingsReveal from './settings/SettingsReveal.vue'
import { formatDateTime } from '~/lib/utils'

const { t, locale } = useI18n()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const config = useRuntimeConfig()

const isClosing = computed(
  () => !!form.value?.closes_at || form.value?.visibility === 'closed',
)

const hasSubmissionLimit = computed(
  () => Number(form.value?.max_submissions_count) > 0,
)

const availabilityStatus = computed(() => {
  if (form.value?.closes_at) {
    return {
      // `dateStyle: 'medium'` names the month, which keeps the string
      // correctly ordered under an RTL base direction without a bidi wrapper.
      label: t('editor.form_settings.security.status_closes_on', {
        date: formatDateTime(form.value.closes_at, locale.value, { dateStyle: 'medium' }),
      }),
      icon: 'i-heroicons-clock',
      tone: 'warning',
    }
  }

  if (hasSubmissionLimit.value) {
    return {
      label: t('editor.form_settings.security.status_limit', {
        count: form.value.max_submissions_count,
      }),
      icon: 'i-heroicons-hashtag',
      tone: 'warning',
    }
  }

  return {
    label: t('editor.form_settings.security.status_always_open'),
    icon: 'i-heroicons-check-circle',
    tone: 'active',
  }
})

// Providers usable by respondents: the API serves the site keys it can also
// verify, and this app's own public env is the fallback. Reading only the env
// would hide the whole bot-protection block on deployments that configure the
// captcha on the API side, leaving owners unable to turn it off.
const availableProviders = computed(() => {
  const apiKeys = form.value?.captcha_site_keys ?? {}

  return {
    recaptcha: apiKeys.recaptcha || config.public.reCaptchaSiteKey,
    hcaptcha: apiKeys.hcaptcha || config.public.hCaptchaSiteKey
  }
})

const hasCaptcha = computed(() => {
  return !!(availableProviders.value.recaptcha || availableProviders.value.hcaptcha) || !!form.value?.use_captcha
})

const captchaOptions = computed(() => {
  const options = []

  if (availableProviders.value.recaptcha || form.value?.captcha_provider === 'recaptcha') {
    options.push({ name: 'reCAPTCHA', value: 'recaptcha' })
  }

  if (availableProviders.value.hcaptcha || form.value?.captcha_provider === 'hcaptcha') {
    options.push({ name: 'hCaptcha', value: 'hcaptcha' })
  }

  return options
})
</script>
