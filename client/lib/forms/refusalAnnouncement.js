/**
 * @fileoverview What a respondent is told when their answers are refused.
 *
 * A refused submit moves focus to the first bad answer, which tells someone
 * listening what is wrong with *that* field. It does not tell them how much
 * else is wrong, so a long form hands back one problem at a time and gives no
 * sense of whether the end is one correction away or six.
 *
 * The message lives in a module-level ref rather than in a component because
 * two different components refuse: `OpenForm` when a page will not advance,
 * and `OpenCompleteForm` when the final submit will not go. Both need the same
 * region, and the region has to be rendered by whichever of them is on screen
 * from the start -- a live region inserted together with its text is not
 * announced by most screen readers, which is how a refused submit ends up
 * silent.
 */
import { ref, nextTick } from 'vue'

export const refusalAnnouncement = ref('')

/** Only fields on the page the respondent can see, never the whole document. */
const FIELD_SCOPE = '.form-group'

/**
 * Count questions, not elements.
 *
 * A matrix marks each of its rows invalid, a phone number marks both its
 * country button and its number box, and a signature marks a control inside
 * its group -- so counting `[aria-invalid]` reports more problems than the
 * respondent can see, which is worse than saying nothing. Each question has
 * exactly one label, so the labels are what to count.
 */
const countInvalidFields = (root) => {
  const scope = root.querySelector(FIELD_SCOPE)
  if (!scope) return 0

  return Array.from(scope.querySelectorAll('label[for]')).filter((label) => {
    // Compared rather than selected: a field id comes from the form owner and
    // is not guaranteed to be a valid CSS identifier.
    const id = label.getAttribute('for')
    const target = Array.from(scope.querySelectorAll('[id]')).find(el => el.id === id)
    if (!target) return false

    return target.getAttribute('aria-invalid') === 'true'
      || target.querySelector('[aria-invalid="true"]') !== null
  }).length
}

export const clearRefusalAnnouncement = () => {
  refusalAnnouncement.value = ''
}

/**
 * @param {(key: string, named: object, plural: number) => string} translate
 * @param {Document} [root]
 * @returns {number} how many answers were refused.
 */
export const announceRefusal = (translate, root = document) => {
  const count = countInvalidFields(root)
  if (!count) return 0

  // Cleared first so a second identical refusal is still spoken. Left as-is,
  // the text would be unchanged and the browser would report nothing to
  // announce -- so submitting twice with the same mistakes would go quiet
  // exactly when the respondent is most stuck.
  refusalAnnouncement.value = ''
  nextTick(() => {
    refusalAnnouncement.value = translate('forms.fields_need_attention', { count }, count)
  })

  return count
}
