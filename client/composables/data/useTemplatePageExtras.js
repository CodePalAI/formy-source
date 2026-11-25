// The optional per-template data of a /templates/{slug} page: its tutorial
// video, its page override and its cover, each null when the template has no
// such file.
//
// The server reads the files and hands the result to the browser in the
// payload, and only when there is something to hand over: a page without
// extras renders, and ships, exactly what it did before they existed, and
// loads no extra code. Hydration therefore never reads a data file; a
// client-side navigation loads the slug's own files before the page renders,
// so the page never flashes from its catalog copy to its override.
//
// `runtime` is lib/templates/template-page-runtime.js, loaded only when the
// page has extras, and null otherwise.

import { computed } from 'vue'
import { importDuringHydration } from '~/lib/browser/hydration-import.js'

const NONE = Object.freeze({ video: null, override: null, cover: null })

export async function useTemplatePageExtras(slug) {
  const nuxtApp = useNuxtApp()
  const state = useState(`template-page-extras:${slug}`)

  if (state.value === undefined && (import.meta.server || !nuxtApp.isHydrating)) {
    const { loadTemplatePageExtras } = await import('~/lib/templates/template-page-registry.js')
    const loaded = await loadTemplatePageExtras(slug).catch((error) => {
      console.error('[template-page-extras]', error)
      return null
    })
    if (loaded) state.value = loaded
  }

  // While hydrating, this chunk is fetched for the first time (the server
  // never preloads a module that is not a component). See hydration-import.js.
  const runtime = state.value
    ? await importDuringHydration(() => import('~/lib/templates/template-page-runtime.js'), nuxtApp)
    : null

  return {
    extras: computed(() => state.value || NONE),
    runtime,
  }
}
