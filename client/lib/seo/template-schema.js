import { extractAnchorIds } from './jump-links.js'

export function resolveTemplateSectionSchema(schema, html, canonicalUrl) {
  if (!schema) return schema

  const anchors = extractAnchorIds(html)
  const fragmentPrefix = `${canonicalUrl}#`
  const hasLiveSection = (element) => !element.url?.startsWith(fragmentPrefix)
    || anchors.has(element.url.slice(fragmentPrefix.length))

  // Graph identifiers are not DOM anchors; validate navigation URLs only.
  if (schema['@type'] === 'WebPage' && Array.isArray(schema.hasPart)) {
    const { hasPart, ...page } = schema
    const sections = hasPart.filter(hasLiveSection)
    return sections.length ? { ...page, hasPart: sections } : page
  }

  if (schema['@type'] === 'ItemList' && Array.isArray(schema.itemListElement)) {
    const items = schema.itemListElement.filter(hasLiveSection)
      .map((item, index) => ({ ...item, position: index + 1 }))
    return items.length ? { ...schema, itemListElement: items, numberOfItems: items.length } : null
  }

  if (schema['@type'] === 'HowTo' && Array.isArray(schema.step)) {
    return {
      ...schema,
      step: schema.step.map((step, index) => hasLiveSection(step)
        ? step
        : { ...step, url: `${canonicalUrl}#howto-step-${index + 1}` }),
    }
  }

  return schema
}
