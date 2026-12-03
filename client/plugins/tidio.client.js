// Lazily injects the Tidio chat widget on the client.
//
// Mirrors the Crisp loader (plugins/crisp.client.js): skip iframes and
// public respondent form pages, defer the script until first user
// interaction or an idle window, and rely on Tidio's own script to
// initialize the widget. The public key comes from
// `NUXT_PUBLIC_TIDIO_PUBLIC_KEY`; if absent, the plugin is a no-op so
// non-prod environments don't load third-party JS unintentionally.

import { isCredentialPath } from '~/lib/privacy/credential-routes.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

const loadOnFirstInteractionEvents = ['pointerdown', 'keydown', 'touchstart']

export default defineNuxtPlugin(() => {
  if (mcpTelemetryBlocked()) return
  const isIframe = useIsIframe()
  const router = useRouter()
  const currentRoute = useRoute()
  const tidioPublicKey = useRuntimeConfig().public.tidioPublicKey

  if (isIframe || !tidioPublicKey) return

  let scheduled = false
  let loaded = false
  let timeoutId = null
  let idleId = null

  const isPublicFormPage = () => currentRoute.name === 'forms-slug'
  const isSuppressedRoute = () => isPublicFormPage() || isCredentialPath(currentRoute.fullPath || currentRoute.path)
  const hideLoadedTidio = () => {
    if (window.tidioChatApi?.hide) window.tidioChatApi.hide()
  }

  const clearScheduledHandles = () => {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId)
      timeoutId = null
    }
    if (idleId !== null && 'cancelIdleCallback' in window) {
      window.cancelIdleCallback(idleId)
      idleId = null
    }
    loadOnFirstInteractionEvents.forEach((eventName) => {
      window.removeEventListener(eventName, loadTidio)
    })
  }

  const loadTidio = () => {
    clearScheduledHandles()
    scheduled = false
    if (isSuppressedRoute() || loaded) {
      if (isCredentialPath(currentRoute.fullPath || currentRoute.path)) hideLoadedTidio()
      return
    }
    if (document.querySelector(`script[data-tidio-key="${tidioPublicKey}"]`)) {
      loaded = true
      return
    }
    const script = document.createElement('script')
    script.src = `https://code.tidio.co/${tidioPublicKey}.js`
    script.async = true
    script.defer = true
    script.dataset.tidioKey = tidioPublicKey
    script.addEventListener('load', () => { loaded = true }, { once: true })
    script.addEventListener('error', () => {
      // Allow a future scheduling pass to retry if the network blip
      // prevented load; keep loaded=false so retries are possible.
      loaded = false
    }, { once: true })
    document.head.appendChild(script)
  }

  const scheduleTidio = () => {
    if (scheduled || loaded || isSuppressedRoute()) return
    scheduled = true

    loadOnFirstInteractionEvents.forEach((eventName) => {
      window.addEventListener(eventName, loadTidio, { once: true, passive: true })
    })

    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(loadTidio, { timeout: 8000 })
    } else {
      timeoutId = window.setTimeout(loadTidio, 8000)
    }
  }

  scheduleTidio()

  router.afterEach((to) => {
    if (to.name === 'forms-slug' || isCredentialPath(to.fullPath || to.path)) {
      clearScheduledHandles()
      scheduled = false
      if (isCredentialPath(to.fullPath || to.path)) hideLoadedTidio()
      return
    }
    scheduleTidio()
  })
})
