import { ref } from 'vue'

/**
 * A first-visit tour that is offered, never started on its own (TourOffer.vue).
 *
 * `start` runs the tour and resolves to whether it was shown; it should pass
 * `complete` as its `onFinish`. Either answer to the offer is final: "not now"
 * is written as seen, and so is a tour that found nothing to point at, so the
 * offer never comes back. Staff inside somebody's account get no offer, as the
 * API would not record their answer.
 *
 * @param {{ start: () => Promise<boolean>|boolean, complete: () => void }} options
 */
export function useTourOffer({ start, complete }) {
  const offered = ref(false)

  const offer = () => {
    if (useAuthStore().isImpersonating) return false
    offered.value = true
    return true
  }

  const accept = () => {
    offered.value = false
    return Promise.resolve(start()).then((shown) => {
      if (!shown) complete()
      return shown
    })
  }

  const dismiss = () => {
    offered.value = false
    complete()
  }

  return { offered, offer, accept, dismiss }
}
