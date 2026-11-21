import { configureCrispRuntime, ensureCrisp } from '~/composables/useCrisp'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

const loadOnFirstInteractionEvents = ['pointerdown', 'keydown', 'touchstart']

export default defineNuxtPlugin(() => {
  if (mcpTelemetryBlocked()) return
  const isIframe = useIsIframe()
  const router = useRouter()
  const currentRoute = useRoute()
  const crispWebsiteId = useRuntimeConfig().public.crispWebsiteId

  configureCrispRuntime({ websiteId: crispWebsiteId, isIframe })

  if (isIframe || !crispWebsiteId) return

  let scheduled = false
  let loaded = false
  let timeoutId = null
  let idleId = null

  const isPublicFormPage = () => currentRoute.name === 'forms-slug'
  const isSuppressedRoute = () => isPublicFormPage() || isCredentialPath(currentRoute.fullPath || currentRoute.path)
  const hideLoadedCrisp = () => {
    if (window.Crisp?.chat?.hide) window.Crisp.chat.hide()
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
      window.removeEventListener(eventName, loadCrisp)
    })
  }

  const loadCrisp = () => {
    clearScheduledHandles()
    scheduled = false
    if (isSuppressedRoute() || loaded) {
      if (isCredentialPath(currentRoute.fullPath || currentRoute.path)) hideLoadedCrisp()
      return
    }
    ensureCrisp({ show: true, websiteId: crispWebsiteId, isIframe }).then((crisp) => {
      loaded = !!crisp
    })
  }

  const scheduleCrisp = () => {
    if (scheduled || loaded || isSuppressedRoute()) return
    scheduled = true

    loadOnFirstInteractionEvents.forEach((eventName) => {
      window.addEventListener(eventName, loadCrisp, { once: true, passive: true })
    })

    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(loadCrisp, { timeout: 8000 })
    } else {
      timeoutId = window.setTimeout(loadCrisp, 8000)
    }
  }

  scheduleCrisp()

  router.afterEach((to) => {
    if (to.name === 'forms-slug' || isCredentialPath(to.fullPath || to.path)) {
      clearScheduledHandles()
      scheduled = false
      if (isCredentialPath(to.fullPath || to.path)) hideLoadedCrisp()
      return
    }
    scheduleCrisp()
  })
})