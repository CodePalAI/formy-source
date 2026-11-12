// The pages whose in-content images show an older version of the page: a
// cover or figure drawn before the page, its card entry or a picture it shows
// changed (docs/seo/images/README.md, "Stale images"). The site hides them
// until they are drawn again (stale-module.mjs), since an image that shows
// something the page no longer says is worse than none. A template's own
// page is left out: it compares its form with its figure as it renders
// (composables/useTemplatePageImages.js).
import { normalizePageImagePath } from '../../../lib/seo/page-images.js'
import { imagePages } from './families/index.mjs'
import { readPageImageData, readPageImageFacts } from './lib.mjs'

const TEMPLATE_PAGE = /^\/templates\/[^/]+$/

export const rerenderCommand = path => `npm run seo:images:render -- --only ${path}`

/**
 * The normalized paths of the pages whose figures to hide, sorted. A page
 * whose images are already hidden (`pending`) or that has no figures is not
 * listed.
 */
export function stalePageFigures({ records = readPageImageData(), facts = readPageImageFacts(), pages } = {}) {
  const list = pages ?? imagePages({ records, facts })
  const byPath = new Map(list.map(page => [normalizePageImagePath(page.path), page]))
  const stale = []
  for (const { path, data } of records) {
    if (data?.pending || !(data?.figures || []).length) continue
    const key = normalizePageImagePath(path)
    const page = byPath.get(key)
    if (page ? page.kind === 'template' : TEMPLATE_PAGE.test(key)) continue
    if (!page || page.excluded || page.missing || data.inputs?.content !== page.content) stale.push(key)
  }
  return stale.sort()
}
