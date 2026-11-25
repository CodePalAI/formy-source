// A template page's own images (docs/seo/images/README.md, "Templates"): the
// figure of its form's first screen on a phone, its share card, and the
// figures inside its text ("Figures inside template pages").
//
// They show only while they picture the form the page renders: the page image
// file keeps the hash of what the capture saw (lib/seo/template-page-images.js),
// and the page compares it with its own form. The answer is settled once, by
// the server or on a client-side arrival, so trying the live preview never
// takes the images away mid-visit. A diagram inside the text pictures the
// page's words, not its form, and shows either way.
import { computed, getCurrentScope, watch } from 'vue'
import { isPageBodyFigure, pageImageKey } from '~/lib/seo/page-images.js'
import { templateRenderHash } from '~/lib/seo/template-page-images.js'

export const TEMPLATE_FIGURE_ID = 'phone'

export async function useTemplatePageImages(path, form) {
  const fresh = useState(`page-images-fresh:${pageImageKey(path)}`, () => null)
  const scope = getCurrentScope()
  const images = await usePageImages(path)

  const settle = (structure) => {
    const data = images.value
    fresh.value = Boolean(
      data
      && !data.pending
      && structure
      && templateRenderHash(structure) === data.inputs?.page,
    )
  }
  if (fresh.value === null) {
    if (import.meta.server || form.value) {
      settle(form.value)
    } else {
      const track = () => watch(form, settle, { once: true })
      if (scope) scope.run(track)
      else track()
    }
  }

  const figure = computed(() => (
    fresh.value
      ? images.value?.figures?.find(entry => entry.id === TEMPLATE_FIGURE_ID && !isPageBodyFigure(entry)) || null
      : null
  ))
  const showCard = computed(() => fresh.value === true && Boolean(images.value?.card))
  const bodyFigures = computed(() => (images.value?.figures || [])
    .filter(entry => isPageBodyFigure(entry) && (entry.kind !== 'capture' || fresh.value === true)))
  return { figure, showCard, bodyFigures }
}
