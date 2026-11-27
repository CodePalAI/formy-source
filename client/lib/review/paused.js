import { httpStatusOf } from '~/lib/sentry/httpStatus.js'
import { studioErrorCode } from '~/lib/studio/power.js'

/**
 * "עין שנייה" while Document Studio's power switch is off: every check needs
 * the docs engine the switch keeps asleep, so a customer's new check (a drop,
 * a recheck, a retry) is refused with 403 `{ code: 'review_paused' }`, and
 * `GET /review/{workspace}/access` says `paused: true`. What is already
 * checked stays open. Contract: docs/features/proposal-review.mdx.
 */

export const REVIEW_PAUSED = 'review_paused'

/** A 403 `review_paused`: the switch went off since access was asked. */
export function isReviewPaused(error) {
  return httpStatusOf(error) === 403 && studioErrorCode(error) === REVIEW_PAUSED
}
