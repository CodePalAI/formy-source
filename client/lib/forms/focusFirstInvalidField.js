/**
 * @fileoverview Take the respondent to the first field they need to fix.
 *
 * A failed submit used to scroll the page and stop there. Someone filling the
 * form with a keyboard or a screen reader was left wherever they were — usually
 * on `<body>`, because the submit button had just been removed or re-rendered —
 * so the next Tab started again from the top of the document, and the error was
 * only ever discovered by hunting for red text.
 *
 * Moving focus to the offending control is what makes the rest of the error
 * plumbing pay off: the control carries `aria-invalid` and an `aria-describedby`
 * pointing at the message, so landing on it announces the field's name, that it
 * is wrong, and what is wrong with it — in one move, in the respondent's own
 * language.
 */

/** Only look inside the rendered page of fields, never the whole document. */
const FIELD_SCOPE = '.form-group'

/**
 * Every field type wires this onto whichever element assistive tech reports
 * state for — the native control for text-like fields, the group container for
 * radios, matrices and switches, the trigger button for dropdowns and dates.
 */
const INVALID = '[aria-invalid="true"]'

const FOCUSABLE = [
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'button',
  // Rich text answers are edited in a contenteditable, which takes focus but is
  // not a control -- without this the respondent would be sent to the field and
  // then left standing next to it.
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

const isDisabled = (el) => el.disabled === true || el.getAttribute('aria-disabled') === 'true'

/**
 * Group containers (`role="radiogroup"`, the file dropzone) carry the invalid
 * state but cannot take focus themselves, so fall through to the first control
 * inside them.
 */
const resolveFocusTarget = (el) => {
  if (!el) return null
  if (el.matches(FOCUSABLE) && !isDisabled(el)) return el
  return Array.from(el.querySelectorAll(FOCUSABLE)).find(candidate => !isDisabled(candidate)) ?? null
}

/**
 * Scroll to the label rather than the control, so the respondent can see what
 * the field is asking for and not just the box they have to correct.
 */
const resolveScrollAnchor = (target, root) => {
  const id = target?.id
  if (!id) return target
  // Compared rather than selected, because a field id is free text and an
  // attribute selector would need escaping that not every engine provides.
  const label = Array.from(root.querySelectorAll('label')).find(l => l.getAttribute('for') === id)
  return label ?? target
}

export const findFirstInvalidField = (root = document, fieldScope = FIELD_SCOPE) =>
  root.querySelector(fieldScope ? `${fieldScope} ${INVALID}` : INVALID)

/**
 * @returns {boolean} whether a field was found to take the respondent to.
 *
 * A scoped `root` means the form is inside something that scrolls on its own —
 * the edit-submission modal, say — where the page itself is locked and moving
 * the window would do nothing. There, ask the browser to reveal the field
 * through whatever chain of scrollers it sits in; on the page, keep the
 * measured offset so the field clears the sticky header.
 */
export function focusFirstInvalidField ({ root = document, headerOffset = 60, view = window, fieldScope = FIELD_SCOPE } = {}) {
  const field = findFirstInvalidField(root, fieldScope)
  if (!field) return false

  const target = resolveFocusTarget(field)
  const anchor = resolveScrollAnchor(target ?? field, root)
  const behavior = view.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth'

  // Focus first, without scrolling, so the browser's own "reveal the focused
  // element" jump does not fight the offset scroll below.
  target?.focus?.({ preventScroll: true })

  if (root !== document && typeof anchor.scrollIntoView === 'function') {
    anchor.scrollIntoView({ block: 'center', behavior })
    return true
  }

  const top = anchor.getBoundingClientRect().top + view.scrollY - headerOffset
  view.scrollTo({ top: Math.max(top, 0), behavior })

  return true
}
