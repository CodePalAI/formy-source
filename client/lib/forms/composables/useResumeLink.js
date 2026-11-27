import { shallowRef, toValue, watch } from 'vue'
import { formsApi } from '~/api/forms'
import cloneDeep from '~/lib/cloneDeep.js'
import { SubmissionVersionError } from '../submission-revision.js'
import { sameAnswers } from '../save-for-later.js'

const LINK_STATUSES = ['expired', 'replaced', 'revoked', 'completed', 'unavailable']

const statusOf = error => error?.response?.status ?? error?.statusCode ?? error?.status ?? null

/**
 * "שמירה והמשך אחר כך": the page opened from an emailed resume link. Opens
 * the draft the link names and continues it in the form manager, then says
 * what happened, in `notice`:
 *
 *   loading | open | expired | replaced | revoked | completed | unavailable
 *   | not_found | rate_limited | error
 *
 * The token arrives in the address's fragment, so it is only known in the
 * browser; nothing here runs on the server, and the notice renders only
 * after mount.
 *
 * @param {Object} options
 * @param {() => string|null} options.token
 * @param {() => Object} options.form - the public form, as the page has it
 * @param {() => boolean} options.enabled - a live copy of the public page
 * @param {Object} options.formManager
 * @param {() => void} options.onFormStale - the page's form is older than
 *   the draft's: reload it (the page's "form changed" path)
 */
export function useResumeLink({ token, form, enabled, formManager, onFormStale }) {
  const notice = shallowRef(null)
  let requested = null
  let staleRevision = null
  let running = false

  const fail = (error) => {
    const status = statusOf(error)
    if (status === 404) notice.value = { status: 'not_found' }
    else if (status === 429) notice.value = { status: 'rate_limited' }
    else notice.value = { status: 'error' }
  }

  const open = async () => {
    const value = toValue(token)
    const config = toValue(form)
    if (running || !value || !toValue(enabled) || !config?.slug || config.is_password_protected) return
    running = true
    requested = value
    notice.value = { status: 'loading' }
    // Anything typed while the draft loads is the newest answer of all.
    const before = cloneDeep(formManager.form?.data?.() ?? {})
    try {
      const reply = await formsApi.resume.open(config.slug, value)
      if (reply?.status !== 'open') {
        notice.value = {
          status: LINK_STATUSES.includes(reply?.status) ? reply.status : 'unavailable',
          expiredAt: reply?.expired_at ?? null,
        }
        return
      }
      const now = formManager.form?.data?.() ?? {}
      const typed = sameAnswers(toValue(form), before, now) ? null : cloneDeep(now)
      const choice = await formManager.saveForLater.resume(reply, { typed })
      staleRevision = null
      notice.value = {
        status: 'open',
        use: choice.use,
        other: choice.other,
        switched: null,
        savedAt: reply.saved_at ?? null,
        expiresAt: reply.expires_at ?? null,
        formChanged: reply.form_changed === true,
        hasSignature: reply.has_signature === true,
      }
    } catch (error) {
      // The page's copy of the form is older than the draft's: reload it,
      // answers kept, and open the draft again once, against the new copy.
      if (error instanceof SubmissionVersionError && staleRevision === null) {
        staleRevision = config.definition_revision ?? null
        notice.value = { status: 'loading' }
        onFormStale?.()
        return
      }
      fail(error)
    } finally {
      running = false
    }
  }

  // Opened behind the form's password: the draft opens once it is entered.
  watch(() => [toValue(token), toValue(form)?.is_password_protected, toValue(enabled)], () => {
    if (toValue(token) !== requested) open()
  })
  watch(() => toValue(form)?.definition_revision, (revision) => {
    if (staleRevision !== null && revision !== staleRevision) {
      requested = null
      open()
    }
  })

  const retry = () => {
    requested = null
    staleRevision = null
    return open()
  }

  const dismiss = () => {
    notice.value = null
  }

  /** The respondent prefers the other draft: the device's own, or the link's. */
  const switchDraft = () => {
    const current = notice.value
    if (current?.status !== 'open' || !current.other) return false
    const before = formManager.form?.data?.() ?? {}
    if (!formManager.saveForLater.switchDraft(current.other)) return false
    const now = current.other.source
    notice.value = {
      ...current,
      use: now,
      switched: now,
      other: {
        source: now === 'link' ? 'device' : 'link',
        answers: cloneDeep(before),
        savedAt: now === 'link' ? new Date().toISOString() : current.savedAt,
      },
    }
    return true
  }

  return { notice, open, retry, dismiss, switchDraft }
}
