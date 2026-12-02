// A page's own images (lib/seo/page-images.js): its card and the figures it
// shows, from data/seo/page-images/<key>/record.json, or null when it has none.
//
// The server reads the file and hands it to the browser in the payload, so
// hydration never loads it; a client-side navigation loads the page's own
// file before the page renders. Figures the build found older than the page
// are left out (withoutStaleFigures) before the record is kept, so the payload
// never carries a figure the page does not show.
import { computed } from 'vue'
import { pageImageKey, withoutStaleFigures } from '~/lib/seo/page-images.js'

export async function usePageImages(path) {
  const nuxtApp = useNuxtApp()
  const state = useState(`page-images:${pageImageKey(path)}`)
  const stale = nuxtApp.$config?.public?.pageImagesStale

  if (state.value === undefined && (import.meta.server || !nuxtApp.isHydrating)) {
    const { loadPageImages } = await import('~/lib/seo/page-image-registry.js')
    const loaded = await loadPageImages(path).catch((error) => {
      console.error('[page-images]', error)
      return null
    })
    if (loaded) state.value = withoutStaleFigures(loaded, path, stale)
  }

  return computed(() => withoutStaleFigures(state.value || null, path, stale))
}
