/**
 * Translate a popover alignment into the logical value floating-ui expects.
 *
 * floating-ui reads `start` and `end` against the direction of the floating
 * element itself, and a popover is teleported to the document body. So when a
 * trigger sits inside a `dir="ltr"` island on an RTL page (the phone field's
 * country selector), `start` lines the list up with the trigger's *right*
 * edge, and a list as wide as the whole field hangs off to the left of it.
 *
 * `left` and `right` name the trigger's physical edge instead and resolve to
 * whichever logical value means that edge in the body's direction.
 *
 * @param {string} align - `start`, `center`, `end`, `left` or `right`
 * @param {string} documentDir - the body's computed direction, `rtl` or `ltr`
 * @returns {'start' | 'center' | 'end'}
 */
export function resolvePopoverAlign (align, documentDir) {
  const rtl = documentDir === 'rtl'
  if (align === 'left') return rtl ? 'end' : 'start'
  if (align === 'right') return rtl ? 'start' : 'end'
  return align === 'center' || align === 'end' ? align : 'start'
}

export function documentDirection () {
  if (typeof document === 'undefined' || !document.body) return 'ltr'
  return getComputedStyle(document.body).direction === 'rtl' ? 'rtl' : 'ltr'
}
