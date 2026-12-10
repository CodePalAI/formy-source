/**
 * @fileoverview The screenshots a help article shows, in reading order: each
 * step's figure, then the "how to check" figures, then each extra section's
 * figure, the order pages/help/[slug].vue renders them in. A figure is shown
 * only when its key names a screenshot (components/pages/help/HelpFigure.vue).
 *
 * The page takes the first as its image in the structured data, and the image
 * sitemap (lib/seo/content-image-sitemap.js) lists them all, so both read the
 * article the same way.
 */

import { helpScreenshot } from '../../data/help/screenshots.js'

/** The figure keys an article's body names, in reading order. */
export function helpArticleFigureKeys(body) {
  if (!body) return []
  return [
    ...(body.steps || []).map((step) => step.figure),
    ...(body.checkFigures || []),
    ...(body.sections || []).map((section) => section.figure),
  ].filter(Boolean)
}

/** The screenshots the article shows, in reading order. */
export function helpArticleScreenshots(body) {
  return helpArticleFigureKeys(body).map(helpScreenshot).filter(Boolean)
}
