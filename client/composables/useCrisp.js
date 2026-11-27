let crispLoadPromise = null
let callbacksBound = false
let pendingUser = null
let runtimeWebsiteId = null
let runtimeIsIframe = false

const getCrispClient = () => (import.meta.client ? window.Crisp || null : null)

// SSR-stable (ignores the client-only iframe check) so it can gate rendering
// without causing a hydration mismatch.
export const isCrispConfigured = () => Boolean(runtimeWebsiteId)

export const isCrispEnabled = () => isCrispConfigured() && !runtimeIsIframe

export const configureCrispRuntime = ({ websiteId, isIframe } = {}) => {
  if (websiteId !== undefined) runtimeWebsiteId = websiteId
  if (isIframe !== undefined) runtimeIsIframe = isIframe
}

const setChatVisibleState = (hidden) => {
  const appStore = useAppStore()
  appStore.crisp = {
    ...appStore.crisp,
    hidden,
  }
}

const bindCallbacks = (crisp) => {
  if (!crisp || callbacksBound) return
  callbacksBound = true
  crisp.chat.onChatOpened(() => {
    useAppStore().crisp.chatOpened = true
  })
  crisp.chat.onChatClosed(() => {
    useAppStore().crisp.chatOpened = false
  })
}

const applyUser = (crisp, user) => {
  if (!crisp || !user) return
  crisp.user.setEmail(user.email)
  crisp.user.setNickname(user.name)
  crisp.session.setData({
    'user_id': user.id,
    'pro-subscription': user?.is_subscribed ?? false,
    'paddle-id': user?.paddle_id ?? '',
    'subscription': user?.has_enterprise_subscription ? 'enterprise' : 'pro',
  })

  if (user?.is_subscribed ?? false) {
    crisp.session.setSegments([
      'subscribed',
      user?.has_enterprise_subscription ? 'enterprise' : 'pro',
    ])
  }
}

export const ensureCrisp = async ({ show = false, websiteId, isIframe } = {}) => {
  if (!import.meta.client) return null
  if (mcpTelemetryBlocked()) return null

  configureCrispRuntime({ websiteId, isIframe })

  if (runtimeIsIframe || !runtimeWebsiteId) return null

  const currentCrisp = getCrispClient()
  if (currentCrisp) {
    bindCallbacks(currentCrisp)
    applyUser(currentCrisp, pendingUser)
    if (show) {
      currentCrisp.chat.show()
      setChatVisibleState(false)
    }
    return currentCrisp
  }

  if (!crispLoadPromise) {
    crispLoadPromise = import('crisp-sdk-web')
      .then(({ Crisp }) => {
        Crisp.configure(runtimeWebsiteId)
        window.Crisp = Crisp
        bindCallbacks(Crisp)
        applyUser(Crisp, pendingUser)
        return Crisp
      })
      .catch((error) => {
        crispLoadPromise = null
        console.error('[Crisp] Failed to load SDK', error)
        return null
      })
  }

  const crisp = await crispLoadPromise
  if (crisp && show) {
    crisp.chat.show()
    setChatVisibleState(false)
  }
  return crisp
}

const withCrisp = (callback, { onUnavailable, ...options } = {}) => {
  return ensureCrisp(options).then((crisp) => {
    if (crisp) callback(crisp)
    else onUnavailable?.()
  }).catch((error) => {
    console.error('[Crisp] Unable to open chat', error)
    onUnavailable?.()
  })
}

export function useCrisp () {
  const support = useSupport()
  configureCrispRuntime({
    websiteId: useRuntimeConfig().public.crispWebsiteId,
    isIframe: useIsIframe(),
  })

  function onCrispInit () {
    bindCallbacks(getCrispClient())
  }

  function openConversation (message = '', topic = 'support') {
    const fallback = () => support.open({ topic, message: message || '' })
    if (!isCrispEnabled()) {
      fallback()
      return
    }
    return withCrisp((crisp) => {
      crisp.chat.show()
      setChatVisibleState(false)
      crisp.chat.open()
      if (message) crisp.message.send('text', message)
    }, { show: true, onUnavailable: fallback })
  }

  function openChat () {
    return openConversation()
  }

  function showChat () {
    withCrisp((crisp) => {
      crisp.chat.show()
      setChatVisibleState(false)
    }, { show: true })
  }

  function hideChat () {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.chat.hide()
    setChatVisibleState(true)
  }

  function closeChat () {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.chat.close()
  }

  function openAndShowChat (message = null) {
    return openConversation(message)
  }

  function contactSales (message = null) {
    return openConversation(message, 'sales')
  }

  function openHelpdesk () {
    withCrisp((crisp) => {
      crisp.chat.show()
      setChatVisibleState(false)
      crisp.chat.open()
      crisp.chat.setHelpdeskView()
    }, { show: true, onUnavailable: () => support.open() })
  }

  function openHelpdeskArticle (articleSlug, locale = 'he') {
    withCrisp((crisp) => {
      crisp.chat.show()
      setChatVisibleState(false)
      crisp.chat.openHelpdeskArticle(locale, articleSlug)
    }, { show: true, onUnavailable: () => support.open() })
  }

  function sendTextMessage (message) {
    withCrisp((crisp) => {
      crisp.message.send('text', message)
    })
  }

  function setUser (user) {
    pendingUser = user
    applyUser(getCrispClient(), user)
  }

  function pushEvent (event, data = {}) {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.session.pushEvent(event, data)
  }

  function setSegments (segments, overwrite = false) {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.session.setSegments(segments, overwrite)
  }

  function showMessage (message, delay = 500) {
    const crisp = getCrispClient()
    if (!crisp) return
    setTimeout(() => {
      crisp.message.show('text', message)
    }, delay)
  }

  function pauseChatBot () {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.session.setData({ 'enum': 'pause_chatbot' })
  }

  function enableChatbot () {
    const crisp = getCrispClient()
    if (!crisp) return
    crisp.session.setData({ 'enum': 'start_chatbot' })
  }

  return {
    crisp: getCrispClient(),
    // Gate helpdesk affordances on this: they point at Crisp helpdesk
    // articles, which only exist when a Crisp workspace is configured.
    isEnabled: isCrispConfigured(),
    onCrispInit,
    openChat,
    contactSales,
    showChat,
    hideChat,
    closeChat,
    openAndShowChat,
    openHelpdesk,
    openHelpdeskArticle,
    sendTextMessage,
    pushEvent,
    setSegments,
    setUser,
    pauseChatBot,
    enableChatbot,
    showMessage,
  }
}
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'
