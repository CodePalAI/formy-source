// The capability index (lib/templates/template-capability-index.js, built by
// scripts/templates/template-catalog-vite-plugin.mjs): for each capability,
// the templates whose own form already uses it. A dynamic import, so only a
// capability page that lists templates loads it, once, and a page hydrating
// from its payload never does.

let indexLoad = null

/** capability id → `[{ slug, name, description, evidence }]`, best first. */
export function loadTemplateCapabilityIndex() {
  indexLoad ||= import('virtual:template-capability-index')
    .then(({ default: index }) => index)
    .catch((error) => {
      indexLoad = null
      throw error
    })
  return indexLoad
}
