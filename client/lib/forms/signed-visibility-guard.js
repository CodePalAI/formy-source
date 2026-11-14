/**
 * Asks before a form that collects signatures goes live through a change of
 * its visibility in the editor: the settings menu, or settings copied from
 * another form. The editor's publish button, the share page and the form
 * menus already ask when the account's signed documents are low or used up.
 *
 * The change is taken back at once, so nothing is saved while the question is
 * open, and put through again only on "publish anyway" (or the trial, which
 * the dialog starts itself). Any other answer leaves the previous visibility.
 * Forms nobody signs are never touched, so their menu does not flicker.
 *
 * @param {object} options
 * @param {(form: object) => boolean} options.applies Whether to ask for this form at all.
 * @param {(form: object) => Promise<string>} options.ask Resolves to `'publish'` to go ahead.
 * @param {() => object|null} options.currentForm The form the editor holds now.
 * @param {() => unknown} [options.session] The editor session, to drop an answer that outlived it.
 */
export function createSignedVisibilityGuard({ applies, ask, currentForm, session = () => null }) {
  // The form whose question is open, and one whose next change to public was
  // just confirmed and must not be asked about again.
  let asking = null
  let confirmed = null

  /**
   * Call with every change of a form's visibility. Returns true when it took
   * the change back to ask first.
   */
  function onChange(form, previous, next) {
    if (!form || next !== 'public' || !['draft', 'closed'].includes(previous)) return false
    if (confirmed === form) {
      confirmed = null
      return false
    }
    if (!applies(form)) return false

    form.visibility = previous
    // One question at a time; the open one decides.
    if (asking === form) return true
    asking = form
    const ticket = session()

    Promise.resolve()
      .then(() => ask(form))
      // The question never stands in the way of publishing, as everywhere.
      .catch(() => 'publish')
      .then((decision) => {
        if (asking === form) asking = null
        if (decision !== 'publish' || currentForm() !== form || session() !== ticket) return
        // Changed again while the question was open: that later choice stands.
        if (form.visibility !== previous) return
        confirmed = form
        form.visibility = 'public'
      })

    return true
  }

  return {
    onChange,
    isAsking: () => asking !== null,
  }
}
