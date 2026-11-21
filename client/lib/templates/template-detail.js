// How a template page arrives at the template it renders, from what it
// loaded: the API's record of the template and the template's content file
// (template-content-registry.js). composables/query/useTemplates.js
// (fetchTemplateDetail) loads them; the template cards' server route builds
// the same form from the API's catalog (lib/templates/template-thumb-forms.js).
// One code path for both, so a card never judges a form by other rules than
// its page.
import { isFormyOwned } from './formy-owned.js'
import { localizeTemplate } from './template-localization.js'

/**
 * The API's record over the local one (the content file's `fallback`). The
 * local structure stands in for an API record that has no fields.
 */
export function mergeWithFallback(template, fallbackTemplate) {
  if (!fallbackTemplate) {
    return template
  }

  if (!template || typeof template !== 'object') {
    return fallbackTemplate
  }

  const merged = { ...fallbackTemplate, ...template }

  const apiStructure = template.structure
  const fallbackStructure = fallbackTemplate.structure
  const apiHasProperties = Array.isArray(apiStructure?.properties) && apiStructure.properties.length > 0

  if (fallbackStructure && (!apiStructure || !apiHasProperties)) {
    merged.structure = {
      ...fallbackStructure,
      ...(apiStructure || {}),
      properties: apiHasProperties ? apiStructure.properties : fallbackStructure.properties,
    }
  }

  return merged
}

/**
 * What a template's page does with the template (pages/templates/[slug].vue):
 * renders it in Hebrew, unless it is unlisted.
 */
export const templatePageTransform = (entry, { localize }) => (entry?.publicly_listed === false ? entry : localize(entry))

const applyTemplateTransform = (template, transform, helpers) => {
  if (!template || typeof transform !== 'function') {
    return template
  }

  return transform(template, helpers)
}

/**
 * One template as fetchTemplateDetail() resolves it. `record` is the API's
 * record of the template, or null when the API has none, or failed and the
 * local record can stand in. `content` is the template's content file,
 * `{ he, fallback }`. A Formy-owned template is its content file alone.
 * Otherwise `normalize(template, slug)` fills in what the record lacks, and
 * `transform(template, { localize })` runs with `localize` bound to the
 * template's own Hebrew content.
 */
export function resolveTemplateDetail(slug, record, content, { transform, normalize = template => template } = {}) {
  const fallbackTemplate = content?.fallback || null
  const helpers = { localize: template => localizeTemplate(template, content?.he) }

  if (isFormyOwned(fallbackTemplate)) {
    return applyTemplateTransform(fallbackTemplate, transform, helpers)
  }

  const resolved = mergeWithFallback(record, fallbackTemplate)

  if (!resolved) {
    return resolved
  }

  return applyTemplateTransform(normalize(resolved, slug), transform, helpers)
}
