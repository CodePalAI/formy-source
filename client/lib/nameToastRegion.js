/**
 * @fileoverview Name the toast region in the reader's own language.
 *
 * Reka renders the toast stack into a `role="region"` landmark and names it
 * itself, in English: "Notifications (F8)". Nuxt UI's `Toaster` forwards a
 * `label` to `ToastProvider` — which is the per-toast announcement prefix — but
 * never passes one to `ToastViewport`, so the landmark's name has no supported
 * route out of the library.
 *
 * That leaves one English string in the middle of an otherwise Hebrew page, on
 * the path a screen-reader user takes when they navigate by landmark to find
 * out what just spoke. It is renamed here instead, once, on the single element
 * the library renders.
 *
 * If Reka ever changes its default the selector simply stops matching and the
 * name reverts to the library's — no crash. A test pins the default so that
 * upgrade is noticed rather than discovered by a respondent.
 */

/** Reka's own default, which is what identifies the element as its viewport. */
export const REKA_DEFAULT_TOAST_REGION_LABEL = 'Notifications ('

const OWNED = 'data-formy-toast-region'

const findToastRegion = (root) =>
  // Once renamed the label no longer matches, so claim it on first sight and
  // find it by that mark afterwards — locale changes have to reach it again.
  root.querySelector(`[${OWNED}]`)
  ?? root.querySelector(`[role="region"][aria-label^="${REKA_DEFAULT_TOAST_REGION_LABEL}"]`)

export function isToastRegionHidden(root = document) {
  return Boolean(findToastRegion(root)?.closest('[aria-hidden="true"], [inert]'))
}

/**
 * @returns {boolean} whether the region was found and named.
 */
export function nameToastRegion (label, root = document) {
  if (!label) return false

  const region = findToastRegion(root)
  if (!region) return false

  region.setAttribute(OWNED, '')
  region.setAttribute('aria-label', label)
  return true
}
