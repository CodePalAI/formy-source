import { computed, ref } from 'vue'
import {
  extractAttribution,
  mergeAttribution,
  sanitizeAttribution,
} from '~/lib/forms/submissionAttribution'

/**
 * Collects campaign attribution for one form instance.
 *
 * Two sources feed it:
 *  - the form's own URL, captured once at initialization
 *  - the host page's URL, delivered over the trusted SDK handshake when the
 *    form is embedded
 *
 * The iframe capture is latched: re-initializing the form (a config swap, a
 * "fill another response" reset) must not re-read the URL and clobber the
 * campaign that produced the visit.
 */
export function useSubmissionAttribution() {
  const iframeAttribution = ref({})
  const parentAttribution = ref({})
  let iframeAttributionCaptured = false

  const attribution = computed(() => mergeAttribution(
    iframeAttribution.value,
    parentAttribution.value,
  ))

  const captureIframeAttribution = (searchParams) => {
    if (iframeAttributionCaptured) return
    // Nothing to read yet: don't burn the latch on an absent value, or a caller
    // that initializes before the route is resolved would permanently lock in
    // an empty campaign.
    if (searchParams === undefined || searchParams === null) return

    iframeAttribution.value = extractAttribution(searchParams)
    iframeAttributionCaptured = true
  }

  const mergeParentAttribution = (parameters) => {
    parentAttribution.value = {
      ...parentAttribution.value,
      ...sanitizeAttribution(parameters),
    }
  }

  return {
    attribution,
    captureIframeAttribution,
    mergeParentAttribution,
  }
}
