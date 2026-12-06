// The pages whose in-content images show an older version of the page: a
// cover or figure drawn before the page, its card entry or a picture it shows
// changed (docs/seo/images/README.md, "Stale images"). The site hides them
// until they are drawn again (stale-module.mjs), since an image that shows
// something the page no longer says is worse than none. A template's own
// page is left out: it compares its form with its figure as it renders
// (composables/useTemplatePageImages.js). The template cards, which show that
// figure as a thumbnail and never render the form, get what the server needs
// to make the same comparison (templateThumbForms()), and the image sitemap
// the figures that comparison hides (templateFormFigures()).
// The figures inside the text of a blog post or a template page are judged
// one by one, each against its own entry and the words of the page it shows
// (families/blog-figures.mjs, staleBodyFigures): one that goes stale hides
// alone, and the page's own figures are judged as before.
import { templateFormFigureKeys } from '../../../lib/seo/image-sitemap.js'
import { isPageBodyFigure, normalizePageImagePath } from '../../../lib/seo/page-images.js'
import { readTemplateContentFiles, templateContentEntry } from '../../../lib/templates/template-content-files.mjs'
import { templateThumbForm } from '../../../lib/templates/template-thumb-forms.js'
import { TEMPLATE_THUMB_FIGURE_ID } from '../../../lib/templates/template-thumbs.js'
import { staleBodyFigures } from './families/blog-figures.mjs'
import { imagePages } from './families/index.mjs'
import { readPageImageData, readPageImageFacts } from './lib.mjs'

const TEMPLATE_PAGE = /^\/templates\/[^/]+$/

export const rerenderCommand = path => `npm run seo:images:render -- --only ${path}`

/**
 * The normalized paths of the pages whose figures to hide, sorted, and the
 * figures inside pages' text to hide, each as `<path>#<id>`
 * (pageBodyFigureStaleKey). A page whose images are already hidden
 * (`pending`) or that has no figures of its own is not listed.
 * `bodyFigures` is staleBodyFigures' list, when already worked out.
 */
export function stalePageFigures({ records = readPageImageData(), facts = readPageImageFacts(), pages, bodyFigures } = {}) {
  const list = pages ?? imagePages({ records, facts })
  const byPath = new Map(list.map(page => [normalizePageImagePath(page.path), page]))
  const stale = []
  for (const { path, data } of records) {
    if (data?.pending || !(data?.figures || []).some(figure => !isPageBodyFigure(figure))) continue
    const key = normalizePageImagePath(path)
    const page = byPath.get(key)
    if (page ? page.kind === 'template' : TEMPLATE_PAGE.test(key)) continue
    if (!page || page.excluded || page.missing || data.inputs?.content !== page.content) stale.push(key)
  }
  for (const { key } of bodyFigures ?? staleBodyFigures({ records, pages: list })) stale.push(key)
  return stale.sort()
}

/**
 * What /_templates/thumbs needs to tell whether a template card may show its
 * page's phone figure as a thumbnail: `forms`, slug -> the form the page
 * renders as far as the build knows it (lib/templates/template-thumb-forms.js),
 * for each template with a live phone figure whose page is indexable and gets
 * images. A Formy-owned template's form is settled here: one whose figure
 * shows an older form gets none, and is listed in `older`, sorted.
 */
export function templateThumbForms({ records = readPageImageData(), facts = readPageImageFacts(), pages, files = readTemplateContentFiles() } = {}) {
  const list = pages ?? imagePages({ records, facts })
  const byPath = new Map(list.filter(page => page.kind === 'template').map(page => [normalizePageImagePath(page.path), page]))
  const forms = {}
  const older = []
  for (const { path, data } of records) {
    const key = normalizePageImagePath(path)
    if (!TEMPLATE_PAGE.test(key) || data?.pending) continue
    if (!(data?.figures || []).some(figure => figure.id === TEMPLATE_THUMB_FIGURE_ID)) continue
    const page = byPath.get(key)
    if (!page || page.excluded) continue
    const slug = key.slice('/templates/'.length)
    const form = templateThumbForm(slug, templateContentEntry(files, slug))
    if (Object.hasOwn(form, 'fixed') && form.fixed !== data.inputs?.page) older.push(slug)
    else forms[slug] = form
  }
  return { forms, older: older.sort() }
}

/**
 * What the image sitemap leaves out of each template page's entry while the
 * page renders another form than its figures picture
 * (server/plugins/sitemap-images.js): `slug -> keys`, the page's figures that
 * show only while it renders that form (templateFormFigureKeys), for every
 * template page whose figures the page itself judges (stalePageFigures leaves
 * it out) and that is not waiting for a render.
 */
export function templateFormFigures({ records = readPageImageData(), facts = readPageImageFacts(), pages } = {}) {
  const list = pages ?? imagePages({ records, facts })
  const byPath = new Map(list.map(page => [normalizePageImagePath(page.path), page]))
  const figures = {}
  for (const { path, data } of records) {
    const key = normalizePageImagePath(path)
    const page = byPath.get(key)
    if (data?.pending || !TEMPLATE_PAGE.test(key) || (page && page.kind !== 'template')) continue
    const keys = templateFormFigureKeys(key, data?.figures)
    if (keys.length) figures[key.slice('/templates/'.length)] = keys
  }
  return figures
}

/**
 * Both from one reading of the records and pages, the template pages'
 * figures the image sitemap leaves out while their form differs
 * (`templateFigures`), and the figures inside posts' text among the stale
 * ones (`bodyFigures`), each with why it hides and its fix.
 */
export function staleImageLists({ records = readPageImageData(), facts = readPageImageFacts() } = {}) {
  const pages = imagePages({ records, facts })
  const bodyFigures = staleBodyFigures({ records, pages })
  return {
    figures: stalePageFigures({ records, facts, pages, bodyFigures }),
    templateThumbs: templateThumbForms({ records, facts, pages }),
    templateFigures: templateFormFigures({ records, facts, pages }),
    bodyFigures,
  }
}
