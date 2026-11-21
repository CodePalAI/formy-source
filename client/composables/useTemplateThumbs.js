// The thumbnails of a list of template cards (lib/templates/template-thumbs.js):
// a card whose template has no cover shows its form's phone figure, while
// /_templates/thumbs says the figure still pictures that form.
//
// The server renders the cards with their thumbnails, and the payload carries
// only the thumbnails of the templates the list shows; hydration reuses them.
// The page asks again once it is interactive when its list changed, the
// server could not read the API, or the answer is older than the server lets
// it be cached, as on a page served from a cache. A server render whose answer
// lacks one of its templates (as before the server has read the API) is
// served but never cached (lib/seo/incomplete-render.js).
//
// `key` names the list in the payload; `slugs` is a getter or ref of the
// listed templates' slugs. Returns `thumbFor(slug)`: the picture
// SingleTemplate.vue binds, or null.
import { computed, onMounted, toValue, watch } from 'vue'
import { markRenderIncomplete } from '~/lib/seo/incomplete-render.js'
import { stableHash } from '~/lib/seo/page-images.js'
import { templateCoverVersion } from '~/lib/templates/template-cover-index.js'
import { templateThumbPicture } from '~/lib/templates/template-thumbs.js'

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

// How long an answer stands: as long as /_templates/thumbs lets it be cached.
const ANSWER_MAX_AGE_MS = 300_000

// Also when the clocks of the server that answered and this browser disagree.
const isOld = checkedAt => !(Math.abs(Date.now() - checkedAt) < ANSWER_MAX_AGE_MS)

// `missing`: the templates the server could not tell about, or null when it
// did not say.
const requestThumbs = () => $fetch('/_templates/thumbs')
  .then(result => ({
    thumbs: isObject(result?.thumbs) ? result.thumbs : {},
    complete: result?.complete === true,
    missing: Array.isArray(result?.missing) ? result.missing : null,
  }))
  .catch(() => ({ thumbs: {}, complete: false, missing: null }))

// { query, thumbs, complete, partial, checkedAt } for the templates in
// `slugs`; `partial` when the answer may lack the thumbnail of one of them.
// Never rejects.
const loadThumbs = (query, slugs) => requestThumbs().then(({ thumbs, complete, missing }) => ({
  query,
  thumbs: Object.fromEntries(slugs.filter(slug => Array.isArray(thumbs[slug])).map(slug => [slug, thumbs[slug]])),
  complete,
  partial: !complete && (missing === null || slugs.some(slug => missing.includes(slug))),
  checkedAt: Date.now(),
}))

export async function useTemplateThumbs(key, slugs) {
  // Everything that needs the component runs before the first await.
  const nuxtApp = useNuxtApp()
  const assetUrl = usePublicAssetUrl()
  const state = useState(`template-thumbs:${key}`, () => null)
  // A cover comes first (SingleTemplate.vue), so a covered template needs none.
  const wanted = computed(() => [...new Set((toValue(slugs) || [])
    .filter(slug => typeof slug === 'string' && slug && !templateCoverVersion(slug)))].sort())
  const query = computed(() => (wanted.value.length ? stableHash(wanted.value) : ''))

  if (import.meta.client) {
    const refresh = (current) => {
      const loaded = state.value
      if (current && (loaded?.query !== current || !loaded.complete || isOld(loaded.checkedAt))) {
        loadThumbs(current, wanted.value).then((next) => {
          if (query.value === current) state.value = next
        })
      }
    }
    onMounted(() => {
      refresh(query.value)
      watch(query, refresh)
    })
  }

  // A list that changed keeps the thumbnails it already has while it asks
  // for the rest: an answer is about each template, not about the list.
  const pictures = computed(() => {
    const loaded = state.value
    const map = new Map()
    if (!isObject(loaded?.thumbs)) return map
    for (const [slug, thumb] of Object.entries(loaded.thumbs)) {
      const picture = templateThumbPicture(slug, thumb, { assetUrl })
      if (picture) map.set(slug, picture)
    }
    return map
  })

  // The server render, and a client visit that already knows the list, wait
  // for the thumbnails; hydration reuses the server's from the payload.
  if (query.value && !nuxtApp.isHydrating && state.value?.query !== query.value) {
    state.value = await loadThumbs(query.value, wanted.value)
    if (state.value.partial) markRenderIncomplete(nuxtApp.ssrContext, `template-thumbs:${key} incomplete`)
  }

  return { thumbFor: slug => pictures.value.get(slug) || null }
}
