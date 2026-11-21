import { useDocumentVisibility, useEventListener, useIntersectionObserver } from '@vueuse/core'
import { visibleJourneyTarget } from '../lib/analytics/journey.js'

export function useJourneyCta(target, details, { trackClicks = true } = {}) {
  const route = useRoute()
  const { record, context } = useJourneyAnalytics(() => toValue(details)?.tool_id)
  // A component's $el is a Text or Comment anchor while it renders a fragment or nothing, and
  // IntersectionObserver.observe() throws on anything that is not an Element (nodeType 1).
  const element = computed(() => {
    const value = toValue(target)
    const node = value?.$el === undefined ? value : value.$el
    return node?.nodeType === 1 ? node : null
  })
  const visibility = useDocumentVisibility()
  const consentHeight = useState('cookie-consent-height', () => 0)
  const exposed = new Set()

  function expose() {
    if (import.meta.server || !context.value.allowed || !visibleJourneyTarget(element.value, document)) return
    const data = toValue(details)
    const key = `${route.path}:${context.value.epoch}:${data?.placement}`
    if (exposed.has(key)) return
    if (record('workflow_cta_viewed', data)) exposed.add(key)
  }

  useIntersectionObserver(element, expose, { threshold: [0, 0.5, 1] })
  watch([element, context, visibility, consentHeight, () => route.path], expose, { flush: 'post' })
  useEventListener(element, 'focus', expose)
  if (trackClicks) {
    useEventListener(element, ['click', 'auxclick'], (event) => {
      if (event.type === 'click' ? event.button !== 0 : event.button !== 1) return
      if (element.value?.closest('[inert], [aria-disabled="true"], [disabled]')) return
      expose()
      record('workflow_cta_clicked', toValue(details))
    }, { capture: true })
  }
}
