// Every indexable page with images of its own, and how each kind of page is
// worded and drawn (docs/seo/images/README.md):
//   template: a template's own page, /templates/<slug> (templates.mjs);
//   card:     every other page, from data/seo/page-image-cards/ (cards.mjs).
import { collectMarketingPages } from '../../page-provenance-inventory.mjs'
import { readPageImageData, readPageImageFacts } from '../lib.mjs'
import * as cards from './cards.mjs'
import * as templates from './templates.mjs'

export const KINDS = Object.freeze({ template: templates, card: cards })

/** Every page, `{ path, kind, family, content, excluded, ... }`, sorted by path. */
export function imagePages({ pages = collectMarketingPages(), records = readPageImageData(), facts = readPageImageFacts(), registry = cards.cardRegistry() } = {}) {
  const templatePages = templates.templateImagePages({ pages })
  return [
    ...templatePages.map(page => ({ ...page, kind: 'template', family: templates.FAMILY })),
    ...cards.cardImagePages({ pages, records, facts, registry, templatePages }),
  ].sort((a, b) => a.path.localeCompare(b.path))
}

/** The pages of `imagePages`, grouped by the directory their images live in. */
export function pagesByFamily(list) {
  const families = {}
  for (const page of list) (families[page.family] ||= []).push(page)
  return families
}
