/**
 * @fileoverview The screenshots a workflow guide shows, in reading order: the
 * chain section's figure, then each stage's figures, the order
 * pages/guides/[slug].vue renders them in. A figure is shown only when its
 * name is in data/guides/figures.js (components/pages/guides/GuideFigure.vue).
 * The image sitemap (lib/seo/content-image-sitemap.js) lists them all.
 */

import { guideFigure } from '../../data/guides/figures.js'

/** The figure names a guide's body gives, in reading order. */
export function guideBodyFigureNames(body) {
  if (!body) return []
  return [
    body.chain?.figure,
    ...(body.stages || []).flatMap((stage) => stage.figures || []),
  ].filter(Boolean)
}

/** The screenshots the guide shows, in reading order. */
export function guideBodyFigures(body) {
  return guideBodyFigureNames(body).map(guideFigure).filter(Boolean)
}
