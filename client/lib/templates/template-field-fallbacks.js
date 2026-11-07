// Per-field fallbacks for a few API templates (data/templates/field-fallbacks.json):
// catalog metadata (types, industries, related templates) that replaces their
// API record's, and a cover image. Small enough to read synchronously wherever
// a template is normalized.
import fieldFallbacks from '../../data/templates/field-fallbacks.json'

export const getTemplateFieldFallback = slug => (
  typeof slug === 'string' && Object.hasOwn(fieldFallbacks, slug) ? fieldFallbacks[slug] : null
)
