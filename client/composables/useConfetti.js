import { ref, onScopeDispose } from "vue"

/**
 * A short celebration that always cleans up after itself.
 *
 * Every consumer here is a moment — a first submission, an accepted gift, a
 * completed checkout — reached from a screen the person then leaves. So the
 * burst has to stop when they leave it. It used to keep running: the unmount
 * hook cleared a ref object rather than the handle inside it, and even when it
 * did fire it only cancelled the pending `stop()` while leaving the emitter
 * running. The result was confetti falling over an unrelated page until
 * something else happened to stop it.
 *
 * Bound to the owning effect scope rather than to a component, so it also
 * disposes correctly for the composables that call it outside a component.
 */
export const useConfetti = () => {
  const timeoutId = ref(null)
  const nuxtApp = useNuxtApp()
  const $confetti = nuxtApp.vueApp.config.globalProperties.$confetti

  function stop() {
    if (timeoutId.value) {
      clearTimeout(timeoutId.value)
      timeoutId.value = null
    }
    $confetti?.stop()
  }

  function play(duration = 3000) {
    if (!$confetti) return

    // Restart rather than stack: two overlapping bursts leave the emitter
    // running past the shorter timer, which is how it used to get stuck on.
    stop()
    $confetti.start({ defaultSize: 6 })
    timeoutId.value = setTimeout(() => {
      timeoutId.value = null
      $confetti.stop()
    }, duration)
  }

  onScopeDispose(stop, true)

  return {
    play,
    stop,
  }
}
