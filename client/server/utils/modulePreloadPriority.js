const LINK_TAG = /<link\b[^>]*>/g
const MODULE_PRELOAD_REL = /\brel="modulepreload"/
const HAS_FETCH_PRIORITY = /\bfetchpriority=/

// Adds fetchpriority="low" to every <link rel="modulepreload"> in rendered head
// markup. Links that already declare a priority are left as they are, so the
// transform is idempotent.
export function lowerModulePreloadPriority(head) {
  if (typeof head !== 'string') return head
  return head.replace(LINK_TAG, (tag) => (
    MODULE_PRELOAD_REL.test(tag) && !HAS_FETCH_PRIORITY.test(tag)
      ? tag.replace(MODULE_PRELOAD_REL, '$& fetchpriority="low"')
      : tag
  ))
}
