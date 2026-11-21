import { onMounted, readonly, ref } from 'vue'
import { detectInAppBrowser } from '~/lib/auth/in-app-browser'

const SERVER_STATE = Object.freeze({ embedded: false, family: null, app: null, platform: 'other' })

/**
 * Which browser the auth surfaces are running in, client side only.
 *
 * The server never answers this: /register and /login are cached per URL, so
 * their HTML must not depend on who asked for it. The first client render
 * therefore matches the server (not embedded) and the real answer lands on
 * mount; the provider order is already right before that, through the
 * `data-iab` attribute the boot script in AuthEntryScaffold sets pre-paint.
 */
export function useInAppBrowser() {
  const state = ref(SERVER_STATE)

  onMounted(() => {
    state.value = detectInAppBrowser(navigator.userAgent)
  })

  return readonly(state)
}

/** Synchronous read for event handlers, which only ever run in the browser. */
export function currentInAppBrowser() {
  if (typeof navigator === 'undefined') return SERVER_STATE
  return detectInAppBrowser(navigator.userAgent)
}
