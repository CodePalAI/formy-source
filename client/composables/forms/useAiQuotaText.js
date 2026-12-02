import { computed, toValue } from 'vue'
import { number } from '~/lib/backoffice/enterprise.js'

/**
 * The words for an AI allowance, shared by every surface that shows one.
 *
 * An author's own allowance is monthly and an upgrade raises it. Inside a
 * workspace an organisation's contract covers, it is the organisation's pooled
 * yearly quota instead: every member draws on it, a pack from Formy extends it,
 * and offering a plan upgrade there would be offering the wrong fix.
 *
 * @param {object} quotaState what `useAiQuota()` returned
 * @param {import('vue').Ref<object|null>} quotaState.quota
 * @param {import('vue').Ref<number|null>} quotaState.remaining
 * @param {import('vue').Ref<boolean>} quotaState.isContract
 */
export function useAiQuotaText({ quota, remaining, isContract }) {
  const { t, locale } = useI18n()
  const fmt = value => number(value, locale.value)
  // Normalised here so every surface branches on the same boolean, whatever
  // shape of `useAiQuota()` it was handed.
  const contract = computed(() => toValue(isContract) === true)

  const pausedManually = computed(() => quota.value?.paused_manually === true)

  /**
   * Whether there is a figure to show at all. A contract with no AI quota
   * has nothing to count down, and neither does an unmetered account.
   */
  const hasFigure = computed(() => {
    if (!quota.value) return false
    if (!contract.value) return true
    return quota.value.limit !== null && quota.value.limit !== undefined
  })

  /** The whole fact, as a sentence. */
  const remainingSentence = computed(() => {
    if (!hasFigure.value) return ''
    const limit = quota.value.limit
    if (!contract.value) {
      return t('ai_quota.remaining', { remaining: remaining.value, limit }, remaining.value ?? 0)
    }
    // Past the quota and still working: a contract that lets AI run on.
    return remaining.value > 0
      ? t('ai_quota.contract.remaining', { remaining: fmt(remaining.value), limit: fmt(limit) }, remaining.value)
      : t('ai_quota.contract.over', { limit: fmt(limit) })
  })

  /** The same fact at the width of a composer row. */
  const remainingShort = computed(() => {
    if (!contract.value) {
      return t('ai_quota.remaining_short', { remaining: remaining.value }, remaining.value ?? 0)
    }
    return remaining.value > 0
      ? t('ai_quota.contract.remaining_short', { remaining: fmt(remaining.value) }, remaining.value)
      : t('ai_quota.contract.over_short')
  })

  const exhaustedTitle = computed(() => {
    if (!contract.value) return t('ai_quota.exhausted_title')
    return pausedManually.value
      ? t('ai_quota.contract.paused_title')
      : t('ai_quota.contract.exhausted_title')
  })

  const exhaustedBody = computed(() => {
    if (!contract.value) return t('ai_quota.exhausted_body', { limit: quota.value?.limit ?? 0 })
    return pausedManually.value
      ? t('ai_quota.contract.paused_body')
      : t('ai_quota.contract.exhausted_body', { limit: fmt(quota.value?.limit ?? 0) })
  })

  /** A plan upgrade lifts a monthly allowance, never an organisation's pool. */
  const canUpgrade = computed(() => !contract.value)

  return {
    isContract: contract,
    hasFigure,
    remainingSentence,
    remainingShort,
    exhaustedTitle,
    exhaustedBody,
    canUpgrade,
  }
}
