// Adds `reviewedBy` and `lastReviewed` to the WebPage node of a page its owner
// (or a named professional) has read and checked, from data/seo/owner-reviews.js
// and nothing else, so the markup always matches the dated line the page shows
// (components/global/OwnerReviewNote.vue). It works on the resolved head, so no
// page has to wire it in, and it never touches a page with no review on record.
import { injectHead } from '#app'
import { OWNER_REVIEWS } from '~/data/seo/owner-reviews.js'

export default defineNuxtPlugin(async (nuxtApp) => {
  // Nothing to add until a page has been reviewed.
  if (!Object.keys(OWNER_REVIEWS).length) return

  const head = injectHead(nuxtApp)
  if (!head?.hooks) return
  const router = useRouter()
  const origin = String(useRuntimeConfig().public?.appUrl || '').replace(/\/+$/, '')
  // Loaded only once a review exists, so the helpers and the authors data they
  // read stay out of the app entry that every page, public forms included, loads.
  const { addOwnerReviewToJsonLdScripts } = await import('~/lib/seo/owner-review.js')

  head.hooks.hook('tags:resolve', (ctx) => {
    const path = router.currentRoute.value?.path
    if (!path) return
    // All of the page's scripts at once, so a WebPage node in one script wins
    // over an FAQPage in another.
    const scripts = []
    for (const tag of ctx.tags) {
      if (tag.tag !== 'script' || !String(tag.props?.type || '').endsWith('ld+json')) continue
      const content = tag.innerHTML ?? tag.textContent
      if (content == null) continue
      scripts.push({ tag, json: typeof content === 'string' ? content : JSON.stringify(content) })
    }
    if (!scripts.length) return
    const next = addOwnerReviewToJsonLdScripts(scripts.map((script) => script.json), { path, origin })
    scripts.forEach(({ tag, json }, index) => {
      if (next[index] === json) return
      if (tag.innerHTML != null) tag.innerHTML = next[index]
      else tag.textContent = next[index]
    })
  })
})
