/**
 * How a phone field arranges its country selector and its number input at a
 * given width.
 *
 * A phone field is two controls in one box, and it is routinely placed in a
 * quarter- or third-width column. The original layout was
 * `grid-cols-[auto_minmax(0,1fr)]` with a fixed `w-[120px]` selector: `auto`
 * held the selector's full 120px while `minmax(0,1fr)` let the number collapse
 * to nothing. Measured on a live form at a third width, that left **11px** of
 * typing area — you could not see the number you had just typed.
 *
 * The rule here is the inverse: the *number* is the field's reason to exist, so
 * it keeps a floor and the selector yields. Below the point where both stop
 * fitting, they stack instead, so neither is ever squeezed to uselessness.
 *
 * Thresholds are in CSS pixels of the field's own width, and were chosen from
 * measurements in Chromium against the shipped theme:
 *
 * | field width | selector | number | usable typing area |
 * |------------:|---------:|-------:|-------------------:|
 * |       672px |    120px |  552px |              518px |
 * |       224px |     88px |  136px |              102px |
 * |       192px |     56px |  136px |              102px |
 * |  under 192  |     full |   full |          full width |
 *
 * 8.5rem (136px) is the number floor: enough for a full international number
 * at the default `md` size, where the input carries 32px of padding.
 */

/**
 * Below this field width the selector and the number stop fitting side by side
 * and stack instead. 192px is a quarter of a 768px form, the narrowest column
 * the public form grid produces at its widest.
 */
export const PHONE_STACK_WIDTH_PX = 192

/**
 * Below this field width the selector is too narrow to show a dial code next
 * to the flag. The dial code is hidden visually but stays in the accessibility
 * tree, and is always visible in the open country list.
 */
export const PHONE_DIAL_CODE_WIDTH_PX = 240

/** Grid template for the number's floor, written out for Tailwind's scanner. */
const SIDE_BY_SIDE = 'grid-cols-[minmax(0,auto)_minmax(8.5rem,1fr)]'
const SIDE_BY_SIDE_MINIMAL = 'grid-cols-[minmax(0,auto)_0.1rem_minmax(8.5rem,1fr)]'
const STACKED = 'grid-cols-1 gap-1'

/**
 * A width of 0 means "not measured yet" — server-rendered markup and the first
 * client paint, before the ResizeObserver reports. That deliberately resolves
 * to the side-by-side layout, which is correct for the great majority of
 * fields, so the common case never flashes through the stacked layout.
 */
const isMeasured = (width) => typeof width === 'number' && Number.isFinite(width) && width > 0

export const isPhoneStacked = (width) => isMeasured(width) && width < PHONE_STACK_WIDTH_PX

export const showPhoneDialCode = (width) =>
  !isMeasured(width) || width >= PHONE_DIAL_CODE_WIDTH_PX || isPhoneStacked(width)

export const phoneGridColumnsClass = (width, theme) => {
  if (isPhoneStacked(width)) return STACKED
  return theme === 'minimal' ? SIDE_BY_SIDE_MINIMAL : SIDE_BY_SIDE
}

/**
 * The themed selector width is a fixed size so the selector stays comfortable
 * in a normal column. `max-w-full` is what lets the grid take that width back
 * when the column is tight, instead of pushing the number out of the field.
 */
export const phoneCountrySelectClass = (width, themedWidthClass) =>
  [themedWidthClass, isPhoneStacked(width) ? 'w-full!' : 'max-w-full']
    .filter(Boolean)
    .join(' ')

/**
 * The two controls only read as a single joined control while they sit side by
 * side. Stacked, each keeps its own themed border radius.
 */
export const phoneCountrySelectInputClass = (width, theme) => {
  if (theme === 'transparent') return '!rounded-none'
  return isPhoneStacked(width) ? '' : '!rounded-r-none'
}

export const phoneNumberInputClass = (width) =>
  isPhoneStacked(width) ? '' : 'border-s-0 !rounded-s-none'

// A letter of a script written right to left: Hebrew or Arabic.
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/

/**
 * The number box is `dir="ltr"`, so a number reads the way people dial it.
 * A Hebrew placeholder in that box starts at its left edge, and when it is
 * wider than the box its first words are cut off at the right: "ר הטלפון של
 * השוכר". While such a placeholder shows, the box runs right to left, so the
 * placeholder starts at the right edge and a long one ends in an ellipsis.
 * The first digit typed hides the placeholder and turns the box back.
 */
export const phonePlaceholderClass = placeholder =>
  RTL_LETTER.test(String(placeholder || ''))
    ? 'placeholder-shown:[direction:rtl] placeholder-shown:text-ellipsis'
    : ''
