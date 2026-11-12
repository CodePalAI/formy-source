import { initialSupportState, isSupportExcludedRoute, supportMailto, SUPPORT_TOPICS } from '~/lib/support.js'
import opnformConfig from '~/opnform.config.js'
import { useCurrentActor } from '~/composables/useCurrentActor.js'

let returnFocusTarget = null

export function useSupport() {
  const state = useState('support-contact', initialSupportState)
  const router = useRouter()
  const { user } = useCurrentActor()
  const { $i18n } = useNuxtApp()

  function open({ topic = 'support', message = '' } = {}) {
    if (!SUPPORT_TOPICS.includes(topic)) {
      throw new Error(`Unknown support topic: ${topic}`)
    }
    const route = router.currentRoute.value
    if (import.meta.client && (useIsIframe() || isSupportExcludedRoute(route))) {
      const mailbox = topic === 'sales' ? opnformConfig.links.sales_email : opnformConfig.links.support_email
      window.open(supportMailto(mailbox, $i18n.t(`support.topics.${topic}`), message), '_self')
      return
    }

    if (import.meta.client && !state.value.open) returnFocusTarget = document.activeElement
    const current = state.value
    const canPrefill = !current.pending && !current.receipt && !current.draft.message.trim()
    current.draft = {
      ...current.draft,
      email: current.draft.email || user.value?.email || '',
      name: current.draft.name || user.value?.name?.replace(/[\r\n]+/g, ' ').trim().slice(0, 120) || '',
      ...(canPrefill ? {
        topic,
        message,
        page: typeof route.name === 'string' ? route.name : '',
      } : {}),
    }
    current.open = true
  }

  function restoreFocus() {
    if (!import.meta.client) return
    const target = returnFocusTarget?.isConnected
      ? returnFocusTarget
      : document.getElementById('support-launcher')
    target?.focus?.({ preventScroll: true })
    returnFocusTarget = null
  }

  return { state, open, restoreFocus }
}
