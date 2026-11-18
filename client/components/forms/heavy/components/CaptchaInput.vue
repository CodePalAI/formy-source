<template>
  <div>
    <div v-if="showCaptcha && isSiteKeyAvailable">
      <RecaptchaV2
        v-if="provider === 'recaptcha'"
        :key="`recaptcha-${componentKey}`"
        ref="captchaRef"
        :sitekey="resolvedSiteKey"
        :theme="darkMode ? 'dark' : 'light'"
        :language="language"
        :size="size"
        @verify="onCaptchaVerify"
        @expired="onCaptchaExpired"
        @opened="onCaptchaOpen"
        @closed="onCaptchaClose"
        @load-error="onCaptchaLoadError"
      />
      <HCaptchaV2
        v-else
        :key="`hcaptcha-${componentKey}`"
        ref="captchaRef"
        :sitekey="resolvedSiteKey"
        :theme="darkMode ? 'dark' : 'light'"
        :language="language"
        @verify="onCaptchaVerify"
        @expired="onCaptchaExpired"
        @opened="onCaptchaOpen"
        @closed="onCaptchaClose"
        @load-error="onCaptchaLoadError"
      />
      <p
        role="status"
        aria-live="polite"
        class="text-sm text-center"
        :class="[statusMessage ? 'mt-2' : '', loadFailed ? 'text-red-700 dark:text-red-300' : 'text-neutral-600 dark:text-neutral-400']"
      >
        {{ statusMessage }}
        <button
          v-if="loadFailed"
          type="button"
          class="underline font-medium"
          @click="retryCaptcha"
        >
          {{ $t('forms.captcha.retry') }}
        </button>
      </p>
    </div>
    <has-error
      :form="form"
      :field-id="formFieldName"
    />
  </div>
</template>

<script setup>
import HCaptchaV2 from './HCaptchaV2.vue'
import RecaptchaV2 from './RecaptchaV2.vue'

const props = defineProps({
  provider: {
    type: String,
    required: true,
    validator: (value) => ['recaptcha', 'hcaptcha'].includes(value)
  },
  form: {
    type: Object,
    required: true
  },
  siteKey: {
    type: String,
    default: null
  },
  language: {
    type: String,
    required: true
  },
  darkMode: {
    type: Boolean,
    default: false
  },
  // reCAPTCHA's widget size: `normal`, `compact`, or `auto` to fit its width.
  size: {
    type: String,
    default: 'normal'
  }
})

const config = useRuntimeConfig()
const reCaptchaSiteKey = config.public.reCaptchaSiteKey
const hCaptchaSiteKey = config.public.hCaptchaSiteKey

const captchaRef = ref(null)
const isIframe = ref(false)
const showCaptcha = ref(true)
const componentKey = ref(0)
const loadFailed = ref(false)
const hasExpired = ref(false)

const { t } = useI18n()

const statusMessage = computed(() => {
  if (loadFailed.value) return t('forms.captcha.load_error')
  if (hasExpired.value) return t('forms.captcha.expired')
  return null
})

const formFieldName = computed(() => props.provider === 'recaptcha' ? 'g-recaptcha-response' : 'h-captcha-response')

// The key served by the API wins; the app's own public env is the fallback.
const resolvedSiteKey = computed(() => {
  const envKey = props.provider === 'recaptcha' ? reCaptchaSiteKey : hCaptchaSiteKey

  return props.siteKey || envKey || null
})

const isSiteKeyAvailable = computed(() => !!resolvedSiteKey.value)

// Watch for provider changes to reset the form field
watch(() => props.provider, async (newProvider, oldProvider) => {
  if (newProvider !== oldProvider) {
    // Clear old provider's value
    if (oldProvider === 'recaptcha') {
      props.form['g-recaptcha-response'] = null
    } else if (oldProvider === 'hcaptcha') {
      props.form['h-captcha-response'] = null
    }

    // Force remount by toggling visibility and incrementing key
    showCaptcha.value = false
    
    // Wait longer to ensure complete cleanup
    await new Promise(resolve => setTimeout(resolve, 1000))
    
    componentKey.value++
    await nextTick()
    
    // Wait again before showing new captcha
    await new Promise(resolve => setTimeout(resolve, 1000))
    
    showCaptcha.value = true
  }
})

onMounted(() => {
  isIframe.value = window.self !== window.top
})

// Add a ref to track if captcha was completed
const wasCaptchaCompleted = ref(false)

// Handle captcha verification
const onCaptchaVerify = (token) => {
  wasCaptchaCompleted.value = true
  loadFailed.value = false
  hasExpired.value = false
  props.form[formFieldName.value] = token
  props.form.errors?.clear?.(formFieldName.value)
  // Also set the DOM element value for compatibility with existing code
  if (import.meta.client) {
    const element = document.getElementsByName(formFieldName.value)[0]
    if (element) element.value = token
  }
}

// Handle captcha expiration.
// The token only lives for two minutes; on a long form (health declaration,
// signature) it routinely dies while the respondent is still filling in
// answers. Without a visible notice they submit an empty token and get an
// error telling them to complete a captcha they already ticked.
const onCaptchaExpired = () => {
  wasCaptchaCompleted.value = false
  hasExpired.value = true
  props.form[formFieldName.value] = null
  // Also clear the DOM element value for compatibility with existing code
  if (import.meta.client) {
    const element = document.getElementsByName(formFieldName.value)[0]
    if (element) element.value = ''
  }
}

// The widget script could not be fetched (blocked origin, offline, timeout)
const onCaptchaLoadError = () => {
  loadFailed.value = true
  hasExpired.value = false
  wasCaptchaCompleted.value = false
  props.form[formFieldName.value] = null
}

const retryCaptcha = async () => {
  loadFailed.value = false
  showCaptcha.value = false
  await nextTick()
  componentKey.value++
  showCaptcha.value = true
}

// Handle iframe resizing
const resizeIframe = (height) => {
  if (!isIframe.value) return
  
  try {
    window.parentIFrame?.size(height)
  } catch {
    // Silently handle error
  }
}

// Handle captcha open/close for iframe resizing
const onCaptchaOpen = () => {
  resizeIframe(500)
  // Ensure the captcha is visible by scrolling to it
  if (import.meta.client) {
    nextTick(() => {
      const captchaElement = captchaRef.value?.$el
      if (captchaElement) {
        captchaElement.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
  }
}

const onCaptchaClose = () => {
  resizeIframe(0)
}

// Method to reset captcha - can be called from parent
defineExpose({
  reset: () => {
    // Only do a full reset if the captcha was previously completed
    if (captchaRef.value) {
      if (wasCaptchaCompleted.value) {
        wasCaptchaCompleted.value = false
        captchaRef.value.reset()
      }
    }
  }
})
</script>

<style>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style> 