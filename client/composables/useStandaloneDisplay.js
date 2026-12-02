import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isStandaloneDisplay } from '~/lib/forms/standalone-display.js'

/**
 * `true` while the page runs as a home-screen app (see
 * lib/forms/standalone-display.js). Always `false` on the server and during
 * hydration, so server and client render the same markup; it settles on mount.
 */
export function useStandaloneDisplay() {
  const standalone = ref(false)
  let query = null
  const update = () => {
    standalone.value = isStandaloneDisplay(window)
  }

  onMounted(() => {
    update()
    try {
      query = window.matchMedia?.('(display-mode: standalone)') ?? null
      query?.addEventListener?.('change', update)
    } catch {
      query = null
    }
  })

  onBeforeUnmount(() => {
    query?.removeEventListener?.('change', update)
  })

  return standalone
}
