<template>
  <div ref="recaptchaRoot" class="recaptcha-container">
    <div ref="recaptchaContainer" />
  </div>
</template>

<script setup>
import { recaptchaSize } from '~/lib/forms/captcha-size.js'

const props = defineProps({
  sitekey: {
    type: String,
    required: true
  },
  theme: {
    type: String,
    default: 'light'
  },
  language: {
    type: String,
    default: 'he'
  },
  // `auto`: the compact widget wherever the normal one would not fit across
  // the width it has, then or after a zoom (see lib/forms/captcha-size.js).
  size: {
    type: String,
    default: 'normal',
    validator: (value) => ['normal', 'compact', 'auto'].includes(value)
  }
})

const emit = defineEmits(['verify', 'expired', 'opened', 'closed', 'load-error'])
const recaptchaRoot = ref(null)
const recaptchaContainer = ref(null)
let widgetId = null
let renderedSize = null
let verified = false
let widthObserver = null

const fittingSize = () => recaptchaSize(props.size, recaptchaRoot.value?.clientWidth ?? 0)

// Google calls error-callback when the widget cannot continue, usually lost
// connectivity, and leaves recovery to the page. A reset recovers a passing
// error, but a lasting one (a site key Google rejects, a filter that blocks
// the frame) errors again at once: resetting on every error reloaded the
// frame four times in three seconds, without end, on customers' public forms.
// So the first reset is immediate, as it always was, the next two wait 2 s
// and 4 s, and then the widget is left alone. Every error still emits
// load-error, so CaptchaInput's message and its retry button stay up; a
// verified token, or a reset from the form, starts the count again.
const AUTO_RESET_DELAYS_MS = [0, 2000, 4000]
let autoResets = 0
let autoResetTimer = null

const clearAutoReset = () => {
  if (autoResetTimer !== null) {
    clearTimeout(autoResetTimer)
    autoResetTimer = null
  }
}

const restartAutoResets = () => {
  clearAutoReset()
  autoResets = 0
}

const onWidgetError = (grecaptcha) => {
  emit('load-error')
  if (widgetId === null || autoResetTimer !== null || autoResets >= AUTO_RESET_DELAYS_MS.length) return

  const id = widgetId
  const delay = AUTO_RESET_DELAYS_MS[autoResets++]
  const resetWidget = () => {
    autoResetTimer = null
    if (widgetId !== id) return
    try {
      grecaptcha.reset(id)
    } catch {
      // The widget is gone; the retry button remounts it
    }
  }

  if (delay === 0) resetWidget()
  else autoResetTimer = setTimeout(resetWidget, delay)
}

// Global script loading state
const SCRIPT_ID = 'recaptcha-script'
let scriptLoadPromise = null

// Google serves the identical widget from both origins with the same keys.
// recaptcha.net is tried first because google.com script origins are blocked
// on some Israeli filtered networks (NetFree/Rimon), but the fallback matters
// just as much: filters that allow google.com and block recaptcha.net used to
// leave the respondent staring at an empty space where the widget should be,
// with the API still demanding a token.
const SCRIPT_ORIGINS = [
  'https://www.recaptcha.net',
  'https://www.google.com'
]

// Add cleanup function similar to hCaptcha
const cleanupRecaptcha = () => {
  // Remove all reCAPTCHA iframes (match any origin: google.com or recaptcha.net)
  document.querySelectorAll('iframe[src*="/recaptcha/"]').forEach(iframe => {
    iframe.remove()
  })

  // Remove all reCAPTCHA scripts (match any origin: google.com or recaptcha.net)
  document.querySelectorAll('script[src*="/recaptcha/"]').forEach(script => {
    script.remove()
  })

  // Remove specific script
  const script = document.getElementById(SCRIPT_ID)
  if (script) {
    script.remove()
  }

  // Clean up global variables
  if (window.grecaptcha) {
    delete window.grecaptcha
  }

  scriptLoadPromise = null
}

const loadScriptFromOrigin = (origin) => new Promise((resolve, reject) => {
  const script = document.createElement('script')
  script.id = SCRIPT_ID
  script.src = `${origin}/recaptcha/api.js?render=explicit`
  script.async = true
  script.defer = true

  let settled = false
  let timeoutId = null

  const settle = (fn, value) => {
    if (settled) return
    settled = true
    if (timeoutId) clearTimeout(timeoutId)
    fn(value)
  }

  script.onload = () => {
    const checkGrecaptcha = () => {
      if (settled) return
      if (window.grecaptcha?.render) {
        settle(resolve, window.grecaptcha)
      } else {
        setTimeout(checkGrecaptcha, 100)
      }
    }
    checkGrecaptcha()
  }

  script.onerror = (error) => settle(reject, error instanceof Error ? error : new Error(`reCAPTCHA script failed to load from ${origin}`))

  timeoutId = setTimeout(() => {
    settle(reject, new Error(`reCAPTCHA script load timeout from ${origin}`))
  }, 10000)

  document.head.appendChild(script)
})

const loadRecaptchaScript = () => {
  if (scriptLoadPromise) return scriptLoadPromise

  // Clean up before loading new script
  cleanupRecaptcha()

  scriptLoadPromise = (async () => {
    // If grecaptcha is already available and ready, use it
    if (window.grecaptcha?.render) {
      return window.grecaptcha
    }

    let lastError = null
    for (const origin of SCRIPT_ORIGINS) {
      try {
        return await loadScriptFromOrigin(origin)
      } catch (error) {
        lastError = error
        // Drop the dead script tag so the next origin starts from a clean slate
        document.getElementById(SCRIPT_ID)?.remove()
      }
    }

    scriptLoadPromise = null
    throw lastError ?? new Error('reCAPTCHA script failed to load')
  })()

  return scriptLoadPromise
}

const renderRecaptcha = async () => {
  try {
    // Clear any existing content first
    if (recaptchaContainer.value) {
      recaptchaContainer.value.innerHTML = ''
    }

    const grecaptcha = await loadRecaptchaScript()
    
    // Double check container still exists after async operation
    if (!recaptchaContainer.value) return

    // Each widget gets an element of its own, so it can be drawn again at
    // another size: Google refuses to render twice into one element.
    const host = document.createElement('div')
    recaptchaContainer.value.replaceChildren(host)
    renderedSize = fittingSize()
    verified = false

    // Render new widget
    widgetId = grecaptcha.render(host, {
      sitekey: props.sitekey,
      theme: props.theme,
      size: renderedSize,
      // Google still expects the legacy ISO code for Hebrew
      hl: props.language === 'he' ? 'iw' : props.language,
      callback: (token) => {
        verified = true
        restartAutoResets()
        emit('verify', token)
      },
      'expired-callback': () => {
        verified = false
        emit('expired')
      },
      'error-callback': () => {
        verified = false
        onWidgetError(grecaptcha)
      }
    })
  } catch (error) {
    scriptLoadPromise = null // Reset promise on error
    widgetId = null
    // Never fail silently: an invisible widget still blocks submission
    // server-side, so the respondent must be told what went wrong.
    emit('load-error', error)
  }
}

// A zoom or a rotation can leave the drawn widget wider than its space. An
// unsolved one is drawn again at the size that fits; a solved one stays, as
// drawing it again would throw the answer away.
const watchWidth = () => {
  if (props.size !== 'auto' || typeof ResizeObserver === 'undefined' || !recaptchaRoot.value) return

  widthObserver = new ResizeObserver(() => {
    if (verified || widgetId === null || fittingSize() === renderedSize) return
    renderRecaptcha()
  })
  widthObserver.observe(recaptchaRoot.value)
}

onMounted(() => {
  renderRecaptcha()
  watchWidth()
})

onBeforeUnmount(() => {
  clearAutoReset()
  widthObserver?.disconnect()
  widthObserver = null

  // Clean up widget and reset state
  if (window.grecaptcha && widgetId !== null) {
    try {
      window.grecaptcha.reset(widgetId)
    } catch {
      // Silently handle error
    }
  }
  
  cleanupRecaptcha()
  
  if (recaptchaContainer.value) {
    recaptchaContainer.value.innerHTML = ''
  }
  
  widgetId = null
})

// Expose reset method that properly reloads the captcha
defineExpose({
  reset: async () => {
    verified = false
    restartAutoResets()
    if (window.grecaptcha && widgetId !== null) {
      try {
        // Try simple reset first
        window.grecaptcha.reset(widgetId)
        return true
      } catch (error) {
        console.error('Error resetting reCAPTCHA, falling back to re-render', error)
      }
    }
    
    // If simple reset fails or no widget exists, do a full reload
    cleanupRecaptcha()
    await renderRecaptcha()
  }
})
</script>

<style>
/* Global CSS to ensure reCAPTCHA iframes always have pointer events enabled */
/* This targets iframes injected anywhere in the DOM by the reCAPTCHA script */
/* Match any origin (google.com or recaptcha.net) so the challenge popup stays clickable */
iframe[src*="/recaptcha/api2/bframe"] {
  pointer-events: auto !important;
}

/* Backup selector for any reCAPTCHA iframe */
iframe[title*="recaptcha"] {
  pointer-events: auto !important;
}
</style>