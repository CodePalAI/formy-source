<template>
  <div v-if="isCaptchaVisible" class="mb-3 px-2 mt-4 mx-auto w-max">
    <CaptchaPlaceholder v-if="showPlaceholder" />
    <ClientOnly v-else>
      <CaptchaInput
        ref="captchaInputRef"
        :provider="provider"
        :site-key="siteKey"
        :form="form"
        :language="language"
        :dark-mode="darkMode"
      />
      <template #fallback>
        <USkeleton class="h-[78px] w-[304px]" />
      </template>
    </ClientOnly>
  </div>
</template>

<script setup>
import CaptchaInput from './CaptchaInput.vue'
import CaptchaPlaceholder from './CaptchaPlaceholder.vue'
import { computed, ref, watch } from 'vue'

const { t } = useI18n()

const props = defineProps({
  formManager: {
    type: Object,
    required: true
  }
})

const captchaInputRef = ref(null)
const runtimeConfig = useRuntimeConfig().public

// Get form and config from the formManager
const form = computed(() => props.formManager.form)
const config = computed(() => props.formManager.config.value)
const structure = props.formManager.structure
const isLastPage = computed(() => structure.value?.isLastPage?.value ?? true)
const language = computed(() => config.value?.language || 'he')
const provider = computed(() => config.value?.captcha_provider || 'recaptcha')
const darkMode = computed(() => props.formManager.darkMode.value)

// Determine if captcha should be shown.
// The site key can come from the API (authoritative: it is the counterpart of
// the secret the API verifies with) or from this app's own public runtime
// config, so a deployment that configured only one of the two still renders a
// widget instead of silently hiding it.
const siteKey = computed(() => {
  if (!config.value?.use_captcha) return null

  const envKey = provider.value === 'recaptcha'
    ? runtimeConfig.reCaptchaSiteKey
    : runtimeConfig.hCaptchaSiteKey

  return config.value.captcha_site_keys?.[provider.value] || envKey || null
})

const isCaptchaRequired = computed(() => {
  if (!config.value?.use_captcha || !isLastPage.value) {
    return false
  }

  return !!siteKey.value
})

// Preview surfaces (editor preview, template preview, submission viewer) never
// reach the API, so there is no token to earn and nothing to enforce: render
// the inert stand-in and stay out of the form's error state entirely.
const showPlaceholder = computed(
  () => props.formManager.strategy.value?.display?.showCaptchaPlaceholder === true
)

const isCaptchaVisible = computed(() => showPlaceholder.value
  ? !!config.value?.use_captcha && isLastPage.value
  : isCaptchaRequired.value)

// Get field name based on provider
const captchaFieldName = computed(() => {
  return provider.value === 'recaptcha' 
    ? 'g-recaptcha-response' 
    : 'h-captcha-response'
})

// Reset captcha when page changes
watch(() => props.formManager.state.currentPage, () => {
  if (captchaInputRef.value) {
    captchaInputRef.value.reset()
  }
})

// Watch the real submit attempt, not `isProcessing`. The unified flag also
// turns on while the manager initializes, so a modal that boots a form on open
// (submission viewer, edit-submission) used to greet the user with "complete
// the security check" before they had touched anything.
watch(() => props.formManager.state.isSubmitting, (isSubmitting, wasSubmitting) => {
  if (showPlaceholder.value) return

  // Case 1: Form is starting to submit and captcha is required but missing
  if (isSubmitting && isCaptchaRequired.value && !form.value[captchaFieldName.value]) {
    form.value.errors.set(captchaFieldName.value, t('forms.captcha.required'))
  }
  
  // Case 2: Form submission just ended AND there are errors
  if (!isSubmitting && wasSubmitting && form.value.errors.any() && captchaInputRef.value) {
    // Reset the captcha when validation fails
    captchaInputRef.value.reset()
  }
})
</script> 