import type { VueWrapper } from '@vue/test-utils'

/**
 * The name a screen reader would announce for an element, resolved the way the
 * accname spec orders it: `aria-labelledby` wins, then `aria-label`, then the
 * element's own text.
 *
 * Tests that assert one specific attribute pin the *mechanism*, and a control
 * can change which mechanism it uses without changing a single thing a
 * respondent hears. Asserting the resolved name instead pins the outcome, which
 * is the part that actually has to stay true.
 */
export const accessibleName = (wrapper: VueWrapper<never>, selector: string): string => {
  const el = wrapper.find(selector)
  if (!el.exists()) return ''

  const labelledBy = el.attributes('aria-labelledby')
  if (labelledBy) {
    return labelledBy
      .split(/\s+/)
      // An attribute selector rather than `#id`, because field names come from
      // form owners and are not guaranteed to be valid CSS identifiers.
      .map(id => wrapper.find(`[id="${id}"]`))
      .filter(part => part.exists())
      .map(part => part.text().trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  return (el.attributes('aria-label') ?? el.text()).replace(/\s+/g, ' ').trim()
}

/**
 * Whether a control tells assistive technology an answer is required, by any of
 * the three routes available to it.
 *
 * `aria-required` is only valid on widget roles -- axe rejects it on
 * `role="group"`, on `role="button"` and on a plain `<button>` -- so a date
 * picker, a file dropzone, a dropdown trigger and a signature pad have to fold
 * the word into their name instead. Which route a given field takes is an
 * implementation detail; that it takes one is not.
 */
export const announcesRequired = (
  wrapper: VueWrapper<never>,
  selector: string,
  requiredWord: string,
): boolean => {
  const el = wrapper.find(selector)
  if (!el.exists()) return false

  if (el.attributes('required') !== undefined) return true
  if (el.attributes('aria-required') === 'true') return true
  if (accessibleName(wrapper, selector).includes(requiredWord)) return true

  // A `group` is not a control -- it is a container the respondent moves
  // through -- so the state belongs to the things inside it. A matrix says it
  // on each row's radiogroup; a signature field says it on the pad. Asserting
  // it on the wrapper would demand markup ARIA does not allow.
  if (el.attributes('role') !== 'group') return false

  return el.findAll('[required], [aria-required="true"], [aria-label]')
    .some(child => child.attributes('required') !== undefined
      || child.attributes('aria-required') === 'true'
      || (child.attributes('aria-label') ?? '').includes(requiredWord))
}

