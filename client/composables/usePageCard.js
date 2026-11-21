import { normalizePageImagePath } from '~/lib/seo/page-images.js'

// The share card of the page being rendered (lib/seo/page-images.js), or
// null. The server looks it up in the map server/plugins/page-cards.js puts on
// the request, and the payload carries the answer to the browser, so the
// hydrated head keeps the og:image the server sent. A page reached by a
// client-side navigation has no card in the browser; its head only matters to
// the crawlers, which always get the server's.
export const usePageCard = () => {
  const route = useRoute()
  const cards = useState('formy-page-cards', () => ({}))
  const path = computed(() => normalizePageImagePath(route.path))

  if (import.meta.server) {
    const lookup = useRequestEvent()?.context?.formyPageCard
    const key = path.value
    if (typeof lookup === 'function' && !(key in cards.value)) {
      cards.value = { ...cards.value, [key]: lookup(key) }
    }
  }

  return computed(() => cards.value[path.value] || null)
}
