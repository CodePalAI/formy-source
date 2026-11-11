import { computed, toValue } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { formatBulletList, upgradeNudgeBullets } from '~/lib/billing/plan-marketing'

/**
 * useUpgradeNudge — the one in-app upgrade offer, shared by every surface that
 * shows one.
 *
 * Two things this exists to prevent.
 *
 * The first is pushing a single plan at everybody. Formy sells four, and a card
 * that says "Pro" to a Free workspace is quoting a price four steps away; this
 * offers the *next* rung instead, so the ask is always one decision.
 *
 * The second is drift. `plan-marketing.js` was written because the pricing
 * page, the homepage block and the upgrade modal each carried a hand-written
 * bullet list, and a feature added to `plans.php` reached none of them. An
 * upsell card with its own hand-written Hebrew sentence is that same bug on a
 * fourth surface, so the line here is derived from the same matrix — add a
 * capability to the backend and the nudge starts selling it.
 *
 * @param {import('vue').Ref<string>|(() => string)|string} currentTier the workspace's plan tier
 */
export function useUpgradeNudge(currentTier) {
  const { tierOrder, tiersByKey, nextTier, formatPlanPrice } = usePlanMatrix()
  const i18n = useI18n()
  const { t } = i18n

  const formatCount = (value) => Number(value).toLocaleString('en-US')

  // Hebrew joins a list with a prefixed vav that changes shape before a digit,
  // so the locale has to reach `Intl.ListFormat`. Kept tolerant of a bare
  // string or a missing locale so a test stub can't crash the card.
  const listLocale = computed(() => toValue(i18n.locale) || 'he')

  // An unrecognized or missing tier ranks lowest rather than disqualifying the
  // workspace: a stale cached flag should under-sell, never show nothing.
  const currentKey = computed(() => {
    const raw = String(toValue(currentTier) || 'free').toLowerCase()
    return tierOrder.value.includes(raw) ? raw : 'free'
  })

  const targetKey = computed(() => nextTier(currentKey.value))
  const target = computed(() => (targetKey.value ? tiersByKey.value?.[targetKey.value] || null : null))

  /** Nothing left to sell: the workspace is already on the top tier. */
  const hasNudge = computed(() => Boolean(target.value))

  // The top tier is quoted, not bought. It carries no self-serve price, so the
  // card asks for a conversation instead of sending someone to a checkout that
  // cannot complete.
  const isContactSales = computed(() => Boolean(target.value) && !Number.isFinite(target.value.monthly))

  const title = computed(() => (targetKey.value ? t(`dashboard.upgrade_nudge.title.${targetKey.value}`) : ''))

  const description = computed(() => {
    if (!target.value) return ''

    const bullets = upgradeNudgeBullets(target.value, tiersByKey.value?.[currentKey.value] || null, {
      t,
      formatCount,
    })

    // A tier that unlocks no new capability flag only lifts ceilings, and
    // "unlimited X, unlimited Y, unlimited Z" is a worse sentence than one
    // written for it.
    return bullets.length
      ? formatBulletList(bullets, listLocale.value)
      : t('dashboard.upgrade_nudge.contact_description')
  })

  const cta = computed(() => t(isContactSales.value
    ? 'dashboard.upgrade_nudge.cta_contact'
    : 'dashboard.upgrade_nudge.cta'))

  const priceHint = computed(() => {
    if (!target.value) return ''

    return isContactSales.value
      ? t('dashboard.upgrade_nudge.price_custom')
      : t('dashboard.upgrade_nudge.price_hint', { price: formatPlanPrice(target.value.monthly) })
  })

  return { hasNudge, targetKey, isContactSales, title, description, cta, priceHint }
}
