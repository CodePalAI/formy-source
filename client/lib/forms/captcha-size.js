// Google draws its reCAPTCHA checkbox at a fixed size: 304 x 78 px, or
// 164 x 144 px compact.
export const RECAPTCHA_NORMAL_WIDTH = 304

/**
 * The widget size to ask Google for. `auto` takes the compact widget where the
 * normal one does not fit the width it is given, so a narrow screen - or a page
 * zoomed to 400% - never scrolls sideways for it (WCAG 1.4.10). A width the
 * layout cannot measure (0) keeps the normal widget.
 *
 * @param {'normal'|'compact'|'auto'} requested
 * @param {number} availableWidth CSS pixels
 * @returns {'normal'|'compact'}
 */
export function recaptchaSize(requested, availableWidth) {
  if (requested !== 'auto') return requested === 'compact' ? 'compact' : 'normal'

  return availableWidth > 0 && availableWidth < RECAPTCHA_NORMAL_WIDTH ? 'compact' : 'normal'
}
