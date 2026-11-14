import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { usePricingTiers } from '../../composables/usePricingTiers'
import {
  MARKETING_TIER_ORDER,
  NUDGE_WITHHELD_CAPABILITIES,
  buildPlanCards,
  formatBulletList,
  formsAndResponsesUnlimitedOnEveryPlan,
  planBullets,
  planCardLines,
  unlimitedAxes,
  upgradeNudgeBullets,
} from '../../lib/billing/plan-marketing'
import { FALLBACK_PLAN_MATRIX, normalizeMatrix } from '../../lib/billing/plan-matrix'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const hebrew = JSON.parse(readFileSync(resolve(clientRoot, 'i18n/lang/he.json'), 'utf8'))
const english = JSON.parse(readFileSync(resolve(clientRoot, 'i18n/lang/en.json'), 'utf8'))
const plansPhp = readFileSync(resolve(clientRoot, '../api/config/plans.php'), 'utf8')

/** Resolve a key against he.json the way vue-i18n would, so the bullets under
 * test are the exact strings a visitor reads. */
const translate = (key: string, params: Record<string, unknown> = {}) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], hebrew)
  if (typeof value !== 'string') throw new Error(`missing he.json key: ${key}`)
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

// The real ladder, not a fixture: `FALLBACK_PLAN_MATRIX` is what ships to a
// visitor before the feature-flag call answers, so testing anything else would
// test copy nobody reads.
const matrix = Object.fromEntries(normalizeMatrix().map((tier) => [tier.key, tier])) as Record<string, any>

const build = (yearly = false, customDomainsAvailable = true) => buildPlanCards({
  tiersByKey: matrix,
  t: translate,
  // Mirrors usePlanMatrix's formatPlanPrice, separator and all: a four-digit
  // annual total is the one price on the page where grouping is visible.
  formatPrice: (value: number) => `₪${Number(value).toLocaleString('en-US')}`,
  formatCount: (value: number) => Number(value).toLocaleString('en-US'),
  yearly,
  customDomainsAvailable,
})

const cards = build(false)
const yearlyCards = build(true)
const cardFor = (key: string) => cards.find((card) => card.key === key)!
const bulletsFor = (key: string) => cardFor(key).bullets.join(' | ')
const quotasFor = (key: string) => cardFor(key).quotas.join(' | ')
const yearlyQuotasFor = (key: string) => yearlyCards.find((card) => card.key === key)!.quotas.join(' | ')
const yearlyBulletsFor = (key: string) => yearlyCards.find((card) => card.key === key)!.bullets.join(' | ')

/** Read one numeric limit for one tier straight out of plans.php. */
const phpLimit = (tierKey: string, limit: string) => {
  const tierBlock = plansPhp.split(`'${tierKey}' => [`)[1] ?? ''
  const match = tierBlock.match(new RegExp(`'${limit}'\\s*=>\\s*([\\w_]+)`))
  if (!match) return undefined
  return match[1] === 'null' ? null : Number(match[1].replace(/_/g, ''))
}

describe('the offline plan matrix mirrors the backend it is a fallback for', () => {
  // The pricing page renders from FALLBACK_PLAN_MATRIX before (and on a slow
  // network, instead of) the live flags. A drifted copy here is a wrong price
  // shown to a real buyer, so it is checked against plans.php directly.
  it.each(MARKETING_TIER_ORDER)('matches plans.php for %s', (key) => {
    const limits = FALLBACK_PLAN_MATRIX.tiers[key].limits as Record<string, unknown>

    for (const limit of [
      'signed_submissions_limit',
      'included_seats',
      'ai_generations_per_month',
      'messaging_credits_per_month',
      'forms',
      'max_signing_steps',
      'custom_domains',
    ]) {
      expect(limits[limit], `${key}.${limit}`).toBe(phpLimit(key, limit))
    }
  })
})

describe('plan marketing copy is derived from the plan matrix', () => {
  it('does not sell language support as a plan benefit on either billing cycle', () => {
    for (const card of [...cards, ...yearlyCards]) {
      expect(card.bullets.join(' | ')).not.toMatch(/עברית|\brtl\b|hebrew_rtl/i)
    }
  })

  it('sells every tier in the backend ladder, in order', () => {
    expect(cards.map((card) => card.key)).toEqual(MARKETING_TIER_ORDER)
    for (const key of MARKETING_TIER_ORDER) {
      expect(plansPhp).toContain(`'${key}' => [`)
    }
  })

  it('quotes the signed-document allowance for the cycle on screen', () => {
    // The meter is monthly, but an annual subscription pools twelve months of
    // it. Quoting "25 a month" beside an annual price understates the offer by
    // a factor of twelve, and the pooling is the reason to buy annually.
    expect(quotasFor('lite')).toContain(translate('pricing.plans.quotas.signed_monthly', { count: '25' }))
    expect(yearlyQuotasFor('lite')).toContain('עד 300 מסמכים חתומים בשנה')
    expect(yearlyQuotasFor('basic')).toContain('עד 1,800 מסמכים חתומים בשנה')
    expect(yearlyQuotasFor('pro')).toContain('עד 6,000 מסמכים חתומים בשנה')
  })

  it('gives the pricing ladder the same signed-document row the card leads with', () => {
    for (const card of [...cards, ...yearlyCards]) {
      expect(card.signedQuota).toBe(card.quotas[0])
    }
    expect(yearlyCards.find((card) => card.key === 'lite')!.signedQuota).toBe('עד 300 מסמכים חתומים בשנה')
  })

  it.each([false, true])('keeps signing participant labels concise across pricing cards (yearly=%s)', (yearly) => {
    const pricingCards = build(yearly)

    for (const key of ['free', 'lite', 'basic']) {
      expect(pricingCards.find((card) => card.key === key)!.bullets).toContain(
        `סבב חתימות של עד ${matrix[key].maxSigningSteps} משתתפים`,
      )
    }
  })

  it('keeps the Free allowance monthly on both toggle positions', () => {
    // Free has no billing period to pool across; it resets with the calendar
    // month either way, and saying "60 a year" would be a promise we do not keep.
    const monthly = translate('pricing.plans.quotas.signed_monthly', { count: '5' })
    expect(quotasFor('free')).toContain(monthly)
    expect(yearlyQuotasFor('free')).toContain(monthly)
  })

  it.each([false, true])('shows Free signing stages, not a disabled upload allowance (yearly=%s)', (yearly) => {
    const free = build(yearly).find((card) => card.key === 'free')!

    expect(free.bullets).toContain(translate('pricing.plans.quotas.signing_steps', { count: '3' }))
    expect(free.bullets).not.toContain(translate('pricing.plans.quotas.upload', { count: '5' }))
    for (const key of ['lite', 'basic', 'pro', 'enterprise']) {
      expect(build(yearly).find((card) => card.key === key)!.bullets).toContain(
        translate('pricing.plans.quotas.upload', { count: String(matrix[key].uploadMb) }),
      )
    }
  })

  it.each([false, undefined])('does not treat a numeric upload ceiling as permission when file_upload=%s', (flag) => {
    const tier = { ...matrix.lite, features: { ...matrix.lite.features, file_upload: flag } }

    const bullets = planBullets(tier, matrix.free, { t: translate, limit: 100 })

    expect(bullets).not.toContain(translate('pricing.plans.features.file_upload'))
    expect(bullets).not.toContain(translate('pricing.plans.quotas.upload', { count: '10' }))
  })

  it('shows an upload allowance when the feature unlocks without changing the stored ceiling', () => {
    const tier = { ...matrix.lite, uploadMb: matrix.free.uploadMb }

    expect(planBullets(tier, matrix.free, { t: translate, limit: 100 })).toContain(
      translate('pricing.plans.quotas.upload', { count: '5' }),
    )
  })

  it('compares every plan on the same axes, not on signatures alone', () => {
    // The defect this replaces: bullets are emitted only where something
    // changes, so the signed-document allowance — exempted from that rule
    // because it is the meter — was the one line repeated on all five cards.
    // Every other number appeared once and vanished, and the ladder read as
    // "pay more, sign more".
    for (const set of [cards, yearlyCards]) {
      for (const card of set) {
        const rows = card.quotas.join(' | ')

        expect(rows, `${card.key} signed documents`).toMatch(/מסמכים חתומים/)
        // Forms and contacts are unlimited on every tier and so can never be
        // emitted by the "unlocked here" rule. They are the direct answer to a
        // metered "1 template / 50 contacts" row on a competitor's card, so
        // they belong on all five of ours.
        expect(rows, `${card.key} forms`).toContain(translate('pricing.plans.quotas.forms_unlimited'))
        expect(rows, `${card.key} contacts`).toContain(translate('pricing.plans.quotas.contacts_unlimited'))
        expect(rows, `${card.key} seats`).toMatch(/חבר/)
        expect(rows, `${card.key} AI`).toMatch(/AI/)

        // The signature is one axis among several rather than the whole story.
        expect(card.quotas.length, card.key).toBeGreaterThanOrEqual(5)
      }
    }
  })

  it('never renders a plural seat count at one seat', () => {
    // "1 חברים כלולים" is broken Hebrew, and one seat is what the two tiers
    // most visitors land on actually bundle.
    for (const key of ['free', 'lite']) {
      expect(quotasFor(key), key).toContain(translate('pricing.plans.quotas.seats_one'))
      expect(quotasFor(key), key).not.toContain(translate('pricing.plans.quotas.seats', { count: '1' }))
    }
  })

  it('advertises AI generation on every plan, including Free', () => {
    // AI moved from a Lite+ flag to a metered allowance available to everyone,
    // so the ladder is now the number, not a yes/no.
    expect(quotasFor('free')).toContain(translate('pricing.plans.quotas.ai_generations', { count: '10' }))
    expect(quotasFor('lite')).toContain(translate('pricing.plans.quotas.ai_generations', { count: '100' }))
    expect(quotasFor('pro')).toContain(translate('pricing.plans.quotas.ai_generations', { count: '1,500' }))
    expect(quotasFor('enterprise')).toContain(translate('pricing.plans.quotas.ai_generations_unlimited'))
  })

  it('names the signing capabilities we give away, on the card that costs nothing', () => {
    // These ship on every tier, so the "unlocked here" rule can never emit
    // them, and they used to be compressed into a single summary line. The
    // local incumbent sells one-time-code verification, the signature trail
    // and the embeddable link as headline bullets on its most expensive tier,
    // and signature refusal on the tier above that. Ours are free, and the
    // pricing page is where that has to be legible.
    for (const key of [
      'signing_round',
      'signer_otp',
      'evidence_trail',
      'signer_tracking',
      'decline_with_reason',
      'share_embed_qr',
    ]) {
      expect(bulletsFor('free'), key).toContain(translate(`pricing.plans.features.${key}`))
    }

    // ...and never repeated on a paid card, where "everything in Free, plus:"
    // already carries them.
    for (const key of ['lite', 'basic', 'pro', 'enterprise']) {
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.features.signer_otp'))
    }
  })

  it('keeps the one-time-code claim on the channel that actually sends it', () => {
    // This bullet sits on the Free card, where the signer code is always
    // emailed: SMS delivery needs phone_delivery (Lite and up), a step set to
    // SMS and a number with recorded permission (SignerIdentityVerifier).
    // Implying we verify identity over SMS is the claim a regulated buyer
    // would rely on, and it would be false. See scripts/check-commercial-claims.sh.
    for (const [name, bundle] of [['he', hebrew], ['en', english]] as const) {
      const copy = (bundle as any).pricing.plans.features.signer_otp
      expect(copy, `signer_otp missing from ${name}.json`).toBeTypeOf('string')
      expect(copy, name).not.toMatch(/SMS|וואטסאפ|WhatsApp/i)
    }
    expect(hebrew.pricing.plans.features.signer_otp).toContain('למייל')
    expect(english.pricing.plans.features.signer_otp).toMatch(/email/i)
  })

  it('sells Morning, bulk send and teammates on the plan that unlocks them', () => {
    // Bulk send moved down to Lite, the entry paid tier: the local incumbent
    // ships it on its cheapest plan, and two meters already bound the cost.
    expect(bulletsFor('free')).not.toContain(translate('pricing.plans.features.bulk_send'))
    expect(bulletsFor('lite')).toContain(translate('pricing.plans.features.bulk_send'))

    for (const key of ['free', 'lite']) {
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.features.morning_integration'))
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.features.team_invites'))
    }

    expect(bulletsFor('basic')).toContain(translate('pricing.plans.features.morning_integration'))
    expect(bulletsFor('basic')).toContain(translate('pricing.plans.features.team_invites'))
    expect(bulletsFor('basic')).not.toContain(translate('pricing.plans.features.bulk_send'))
  })

  it('states the seat bundle where it grows', () => {
    expect(quotasFor('basic')).toContain(translate('pricing.plans.quotas.seats', { count: '3' }))
    expect(quotasFor('pro')).toContain(translate('pricing.plans.quotas.seats', { count: '10' }))
    expect(quotasFor('enterprise')).toContain(translate('pricing.plans.quotas.seats_unlimited'))
  })

  it('sells the extra workspace on the tier that grants it', () => {
    // Pro is where the single-workspace cap comes off, and until now nothing
    // derived a bullet from it, so the tier that grants it never said so.
    expect(phpLimit('basic', 'workspaces')).toBe(1)
    expect(phpLimit('pro', 'workspaces')).toBeNull()
    expect(bulletsFor('pro')).toContain(translate('pricing.plans.quotas.workspaces_unlimited'))
    for (const key of ['free', 'lite', 'basic']) {
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.quotas.workspaces_unlimited'))
    }
  })

  it('puts the custom domain on Basic, where the backend now grants it', () => {
    // It sits below the capability bullets rather than with the other quotas:
    // it reads like a quota but behaves like a nice-to-have, and ranking it
    // with the numbers pushed "invite teammates" off the Basic card — on the
    // tier whose whole reason for existing is a three-seat bundle.
    for (const key of ['free', 'lite']) {
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.quotas.custom_domains'))
    }
    expect(bulletsFor('basic')).toContain(translate('pricing.plans.quotas.custom_domains'))
    expect(bulletsFor('basic')).toContain(translate('pricing.plans.features.team_invites'))
  })

  it('never advertises a capability the backend has switched off', () => {
    // `sso` is `false` on every tier until Formy actually ships it.
    expect(plansPhp).not.toMatch(/'sso'\s*=>\s*true/)
    for (const key of MARKETING_TIER_ORDER) {
      expect(bulletsFor(key), key).not.toContain(translate('pricing.plans.features.sso'))
    }
  })

  it('makes no messaging claim on the plan cards', () => {
    // SMS is live from Lite (25 / 150 / 500 credits a month, unlimited on
    // Unlimited), but the cards don't sell it, and customer WhatsApp is not
    // provisioned at all (messaging.whatsapp=false). Putting SMS on a card is
    // a pricing decision; see docs/competitive/positioning-and-claims.md §3.
    for (const card of [...cards, ...yearlyCards]) {
      expect([...card.quotas, ...card.bullets].join(' | '), card.key).not.toMatch(/וואטסאפ|SMS/)
    }
  })

  it('repeats no bullet that the plan below already granted', () => {
    // Cards say "everything in X, plus:", so a repeated line reads as if the
    // cheaper plan lacked it. This governs the capability list only — the
    // quota block above it is repeated on purpose, and sits above the divider
    // and outside the "plus:" heading precisely so it reads as a comparison
    // rather than as a claim about what this tier adds.
    for (const set of [cards, yearlyCards]) {
      for (let index = 1; index < MARKETING_TIER_ORDER.length; index += 1) {
        const current = set.find((card) => card.key === MARKETING_TIER_ORDER[index])!
        const previous = set.find((card) => card.key === MARKETING_TIER_ORDER[index - 1])!
        const shared = current.bullets.filter((bullet) => previous.bullets.includes(bullet))

        expect(shared, MARKETING_TIER_ORDER[index]).toEqual([])
      }
    }
  })

  it('quotes limits and prices straight from the matrix', () => {
    expect(quotasFor('free')).toContain(translate('pricing.plans.quotas.forms_unlimited'))
    expect(bulletsFor('pro')).toContain(translate('pricing.plans.quotas.upload', { count: '50' }))

    expect(cardFor('pro').monthlyPrice).toBe('₪179')
    expect(cardFor('pro').yearlyPrice).toBe('₪149')
    // 149/179 is a 16.75% saving; the badge must not round up into a claim.
    expect(cardFor('pro').yearlySavingsPercent).toBeLessThanOrEqual(17)
    expect(cardFor('lite').yearlySavingsPercent).toBeLessThanOrEqual(18)
  })

  it('states the amount actually charged on the annual cycle', () => {
    // The headline is a per-month figure but the card bills once a year, so the
    // real charge has to be on the card next to it.
    expect(cardFor('pro').yearlyTotalPrice).toBe('₪1,788')
    expect(cardFor('basic').yearlyTotalPrice).toBe('₪888')
    expect(cardFor('free').yearlyTotalPrice).toBe('₪0')
    expect(cardFor('enterprise').yearlyTotalPrice).toBe(translate('pricing.plans.custom_price'))
  })

  it('never advertises a bigger saving than the cheapest plan actually gives', () => {
    // The per-card badge floors the real percentage while the toggle makes one
    // claim for the whole ladder. When the ladder was repriced these drifted
    // apart, and the page showed "save 17%" directly above a "16%" badge.
    const claimed = [
      'pricing.billing_cycle.save_discount',
      'pricing.billing_cycle.switch_to_yearly',
      'pricing.subscription.discount_badge',
      'pricing.subscription.yearly_discount_toggle',
    ].flatMap((key) => [...translate(key).matchAll(/(\d+)%/g)].map((m) => Number(m[1])))

    expect(claimed.length).toBeGreaterThan(0)

    const best = Math.max(...cards.map((card) => card.yearlySavingsPercent))
    for (const percent of claimed) {
      expect(percent, 'no headline may promise more than the best plan gives').toBeLessThanOrEqual(best)
    }

    // Any plan that saves less than the headline means the headline is a
    // ceiling, so it has to be worded as one.
    if (cards.some((card) => card.hasYearlyDiscount && card.yearlySavingsPercent < best)) {
      for (const key of ['pricing.billing_cycle.save_discount', 'pricing.subscription.discount_badge']) {
        expect(translate(key), key).toMatch(/עד|up to/)
      }
    }
  })

  it('renders the top tier as contact-sales rather than a free plan', () => {
    // A `null` price must not collapse into "₪0" on the card or in JSON-LD.
    expect(cardFor('enterprise').isContactSales).toBe(true)
    expect(cardFor('enterprise').isFree).toBe(false)
    expect(cardFor('enterprise').monthlyPrice).toBe(translate('pricing.plans.custom_price'))
    expect(cardFor('enterprise').upgradeIntent).toBeNull()

    expect(cardFor('free').isFree).toBe(true)
    expect(cardFor('free').upgradeIntent).toBeNull()
    expect(cardFor('lite').upgradeIntent).toBe('lite')
  })

  it('marks one recommended plan and inherits from the plan below', () => {
    expect(cards.filter((card) => card.highlighted).map((card) => card.key)).toEqual(['basic'])
    expect(cardFor('free').inheritsFrom).toBeNull()
    expect(cardFor('pro').inheritsFrom).toBe(translate('pricing.plans.tiers.basic.name'))
  })

  it('keeps every card within the budget the layout is built for', () => {
    // The card is two blocks now: a repeated quota block, then the
    // capabilities this tier adds. The ceiling is editorial rather than a
    // layout limit — the point is that a card stays an offer instead of
    // becoming a spec sheet.
    //
    // The capability floor is three, not four, because of what the top of the
    // ladder actually is: Unlimited adds no new *flag* over Pro, it only lifts
    // ceilings, and those now read in the quota block as five rows of "ללא
    // הגבלה". Demanding a fourth capability line there would be demanding a
    // feature we do not sell.
    for (const card of [...cards, ...yearlyCards]) {
      expect(card.quotas.length, card.key).toBeGreaterThanOrEqual(5)
      expect(card.bullets.length, card.key).toBeGreaterThanOrEqual(3)
      expect(card.bullets.length, card.key).toBeLessThanOrEqual(10)
    }
  })

  it('honours a tighter budget for the in-app upgrade modal', () => {
    const bullets = planBullets(matrix.pro, matrix.basic, { t: translate, limit: 6 })
    expect(bullets.length).toBeLessThanOrEqual(6)
  })

  it('degrades to an empty list rather than throwing on a missing tier', () => {
    expect(planBullets(null, null, { t: translate })).toEqual([])
    expect(buildPlanCards({ tiersByKey: {}, t: translate, formatPrice: String })).toEqual([])
  })
})

describe('custom-domain entitlement is separate from service availability', () => {
  afterEach(() => vi.unstubAllGlobals())

  const unavailable = (entitlement: string) => translate(
    'pricing.plans.quotas.custom_domains_unavailable',
    { entitlement },
  )
  const unconfirmed = (entitlement: string) => translate(
    'pricing.plans.quotas.custom_domains_unconfirmed',
    { entitlement },
  )

  it.each([false, true])('keeps the entitlement but qualifies unavailable domains (yearly=%s)', (yearly) => {
    const enabled = build(yearly, true)
    const disabled = build(yearly, false)

    for (const [key, labelKey] of [
      ['basic', 'custom_domains'],
      ['enterprise', 'custom_domains_unlimited'],
    ]) {
      const entitlement = translate(`pricing.plans.quotas.${labelKey}`)
      const before = enabled.find(card => card.key === key)!
      const after = disabled.find(card => card.key === key)!
      expect(before.bullets).toContain(entitlement)
      expect(after.bullets).not.toContain(entitlement)
      expect(after.bullets).toContain(unavailable(entitlement))
      expect(after.bullets.indexOf(unavailable(entitlement))).toBe(before.bullets.indexOf(entitlement))
      expect(after.bullets.length).toBe(before.bullets.length)
    }

    expect(disabled.map(({ bullets, ...card }) => card))
      .toEqual(enabled.map(({ bullets, ...card }) => card))
    for (const key of ['free', 'lite']) {
      expect(disabled.find(card => card.key === key)!.bullets)
        .toEqual(enabled.find(card => card.key === key)!.bullets)
    }
  })

  it('does not advertise availability when a direct caller supplies only the catalog', () => {
    const entitlement = translate('pricing.plans.quotas.custom_domains')
    const bullets = planBullets(matrix.basic, matrix.lite, { t: translate, limit: 100 })
    const cards = buildPlanCards({ tiersByKey: matrix, t: translate, formatPrice: String })

    expect(bullets).toContain(unconfirmed(entitlement))
    expect(bullets).not.toContain(entitlement)
    expect(bullets).not.toContain(unavailable(entitlement))
    expect(cards.find(card => card.key === 'basic')!.bullets).toContain(unconfirmed(entitlement))
  })

  it('updates actual public pricing cards when the live capability is refreshed', () => {
    const flags = ref<Record<string, unknown>>({})
    const yearly = ref(false)
    vi.stubGlobal('useState', (key: string) => {
      if (key !== 'featureFlags') throw new Error(`Unexpected state: ${key}`)
      return flags
    })
    vi.stubGlobal('useI18n', () => ({ t: translate }))
    const cards = usePricingTiers({ yearly })
    const entitlement = translate('pricing.plans.quotas.custom_domains')
    const prices = cards.value.map(card => [card.monthlyPrice, card.yearlyPrice, card.yearlyTotalPrice])

    for (const available of [undefined, null, 'true', false, true, false, true]) {
      flags.value = available === undefined ? {} : { custom_domains: available }
      const basic = cards.value.find(card => card.key === 'basic')!
      const expected = available === true
        ? entitlement
        : available === false ? unavailable(entitlement) : unconfirmed(entitlement)
      expect(basic.bullets).toContain(expected)
      for (const other of [entitlement, unavailable(entitlement), unconfirmed(entitlement)]) {
        if (other !== expected) expect(basic.bullets).not.toContain(other)
      }
      expect(cards.value.map(card => [card.monthlyPrice, card.yearlyPrice, card.yearlyTotalPrice])).toEqual(prices)
    }

    yearly.value = true
    expect(cards.value.find(card => card.key === 'basic')!.quotas).toContain(
      translate('pricing.plans.quotas.signed_yearly_pool', { count: '1,800' }),
    )
    expect(cards.value.find(card => card.key === 'basic')!.bullets).toContain(entitlement)
  })

  it.each([
    'composables/usePricingTiers.js',
    'components/pages/pricing/SubscriptionModal.vue',
  ])('threads the reactive service capability through the actual %s consumer', (path) => {
    const source = readFileSync(resolve(clientRoot, path), 'utf8')
    expect(source).toContain("useFeatureFlagRef('custom_domains', null)")
    expect(source).toContain('customDomainsAvailable: customDomainsAvailable.value')
  })

  it('qualifies the entitlement in the comparison notes in both locales', () => {
    // The paid-plan FAQ answer that carried this left the page; the full
    // comparison states the entitlement and its availability side by side.
    expect(hebrew.pricing.compare.notes.custom_domain_unavailable).toContain('היכולת אינה זמינה כעת בשירות')
    expect(hebrew.pricing.compare.notes.custom_domain_unconfirmed).toContain('זמינות היכולת בשירות אינה ידועה כעת')
    expect(english.pricing.compare.notes.custom_domain_unavailable).toContain('not currently available on this service')
    expect(english.pricing.compare.notes.custom_domain_unconfirmed).toContain('service availability is not confirmed')
    expect(english.pricing.plans.quotas.custom_domains_unavailable).toContain('{entitlement}')
  })
})

describe('plan marketing copy is fully translated', () => {
  it('defines every key the builder can reach, in both locales', () => {
    const keys: string[] = []
    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') return keys.push(path)
      for (const [name, child] of Object.entries(node as Record<string, unknown>)) {
        walk(child, `${path}.${name}`)
      }
    }
    walk(hebrew.pricing.plans, 'pricing.plans')

    expect(keys.length).toBeGreaterThan(30)
    for (const key of keys) {
      const value = key.split('.').reduce<any>((node, part) => node?.[part], english)
      expect(typeof value, `${key} missing from en.json`).toBe('string')
    }
  })

  it('translates every plan-limit upgrade scenario in both locales', () => {
    // A scenario the backend can emit but the frontend cannot name renders the
    // raw i18n key inside the upgrade modal.
    for (const scenario of Object.keys(hebrew.plan_limits.scenarios)) {
      for (const [name, bundle] of [['he', hebrew], ['en', english]] as const) {
        const copy = (bundle as any).plan_limits.scenarios[scenario]
        expect(typeof copy?.title, `${scenario}.title missing from ${name}.json`).toBe('string')
        expect(typeof copy?.description, `${scenario}.description missing from ${name}.json`).toBe('string')
      }
    }
  })

  it('names the tier that actually grants a feature, wherever copy names one', () => {
    // Bullets are derived, but the upsell that fires when someone *hits* a gate
    // is hand-written prose with a tier name in it ("bulk send is available
    // from Basic"). Nothing connected that sentence to plans.php, so moving a
    // flag down the ladder left the wall telling people to buy a plan one tier
    // more expensive than the one that would have unlocked it. That is the
    // worst place in the product to be wrong: the reader is already blocked,
    // already annoyed, and about to pay.
    const TIER_NAMED_BY_SCENARIO: Record<string, string> = {
      bulk_send: 'bulk_send',
      team_seats: 'team_invites',
      pro_integration: 'pro_integrations',
      morning_integration: 'morning_integration',
    }

    const minimumTierFor = (feature: string) => MARKETING_TIER_ORDER
      .find((key) => matrix[key]?.features?.[feature] === true)

    const TIER_WORDS: Record<string, RegExp> = {
      free: /חינם|Free/,
      lite: /לייט|Lite/,
      basic: /בייסיק|Basic/,
      pro: /פרו|Pro/,
      enterprise: /ללא הגבלה|Unlimited/,
    }

    for (const [scenario, feature] of Object.entries(TIER_NAMED_BY_SCENARIO)) {
      const granting = minimumTierFor(feature)
      expect(granting, `no tier grants ${feature}`).toBeTruthy()

      for (const [name, bundle] of [['he', hebrew], ['en', english]] as const) {
        // Title only. A description may legitimately compare tiers ("Basic
        // includes three seats, Pro ten"), but the title is the sentence that
        // says where the thing you just hit becomes available, and it can name
        // exactly one plan without lying.
        const title = (bundle as any).plan_limits.scenarios[scenario].title

        for (const [tier, word] of Object.entries(TIER_WORDS)) {
          if (tier === granting) continue
          expect(title, `${name}.json ${scenario} title names ${tier}, but ${feature} is granted by ${granting}`)
            .not.toMatch(word)
        }
      }
    }
  })
})

describe('signing participant marketing respects the configuration ceiling', () => {
  const requestSource = readFileSync(
    resolve(clientRoot, '../api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php'),
    'utf8',
  )

  it('keeps nominal participant limits and unrelated unlimited axes unchanged', () => {
    expect(MARKETING_TIER_ORDER.map(key => matrix[key].maxSigningSteps)).toEqual([3, 5, 10, null, null])
    for (const key of ['pro', 'enterprise']) {
      expect(phpLimit(key, 'max_signing_steps')).toBeNull()
      expect(matrix[key].forms).toBeNull()
      expect(matrix[key].workspaces).toBeNull()
    }
    expect(matrix.pro.signedLimit).toBe(500)
    expect(matrix.enterprise.signedLimit).toBeNull()
    expect(matrix.pro.includedSeats).toBe(10)
    expect(matrix.enterprise.includedSeats).toBeNull()
  })

  it.each([['he', hebrew], ['en', english]] as const)('%s discloses the actual server cap in cards and truncated modal/checkout lists', (locale, bundle) => {
    const rule = requestSource.match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
    expect(rule, 'the participant array must retain an explicit server maximum').not.toBeNull()
    const serverCap = Number(rule![1])
    const t = (key: string, params: Record<string, unknown> = {}) => {
      const value = key.split('.').reduce<unknown>((node, part) =>
        node && typeof node === 'object' ? Reflect.get(node, part) : undefined, bundle)
      if (typeof value !== 'string') throw new Error(`missing ${locale} key: ${key}`)
      return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
    }
    const disclosure = t('pricing.plans.quotas.signing_steps_unlimited', { count: serverCap })
    expect(disclosure).toMatch(/משתתפים מוגדרים|configured participants/)
    expect(disclosure).toMatch(/תקרת השמירה הנוכחית|current save limit/)
    expect(disclosure).toMatch(/ללא תקרת מסלול נוספת|no additional plan cap/)
    expect(disclosure).not.toMatch(/ללא הגבלת שלבים|unlimited steps/i)
    expect(t('pricing.plans.features.signing_flows_unlimited')).toBe(disclosure)

    for (const yearly of [false, true]) {
      const localizedCards = buildPlanCards({ tiersByKey: matrix, t, formatPrice: String, yearly })
      const pro = localizedCards.find(card => card.key === 'pro')!
      const enterprise = localizedCards.find(card => card.key === 'enterprise')!
      expect(pro.bullets).toContain(disclosure)
      expect(enterprise.inheritsFrom).toBe(pro.name)
      expect(enterprise.bullets.join(' | ')).not.toMatch(/ללא הגבלת שלבים|unlimited steps/i)
      for (const key of ['free', 'lite', 'basic']) {
        expect(localizedCards.find(card => card.key === key)!.bullets).toContain(
          t('pricing.plans.quotas.signing_steps', { count: matrix[key].maxSigningSteps }),
        )
      }
      for (const limit of [6, 8]) {
        const bullets = planBullets(matrix.pro, matrix.basic, { t, limit, yearly })
        expect(bullets).toHaveLength(limit)
        expect(bullets).toContain(disclosure)
      }
    }
  })
})

describe('the upgrade modal sells the same allowance the pricing page does', () => {
  // The modal does not go through buildPlanCards -- it calls planBullets
  // directly, and for a long time it called it without `yearly`. planBullets
  // defaults that to false, so an annual visitor inside the modal was shown
  // "up to 25 signed documents per month" for an allowance that actually pools
  // to 300 a year. Nothing threw and nothing looked broken; the offer was
  // simply understated by a factor of twelve on the last screen before payment,
  // which is also the screen where the annual toggle lives.
  //
  // The behavioural half of this pair passed throughout, because the bug was
  // never in planBullets. Only the source check below would have caught it.
  const modalSource = readFileSync(
    resolve(clientRoot, 'components/pages/pricing/SubscriptionModal.vue'),
    'utf8',
  )

  it('passes the billing period into the bullet builder', () => {
    const call = modalSource.match(/planBullets\(([\s\S]*?)\n  \)/)
    expect(call, 'SubscriptionModal no longer calls planBullets directly').not.toBeNull()
    expect(call![1]).toMatch(/\byearly\b/)
  })

  it('recomputes those bullets when the visitor flips the toggle', () => {
    // Passing `yearly` is not enough on its own: the value has to reach
    // planBullets from the reactive ref, or the cards freeze on whichever
    // period the modal happened to open with.
    expect(modalSource).toMatch(/planCardBenefits\(key,\s*isYearly\.value\)/)
  })

  it('renders the pooled annual figure through the modal call shape', () => {
    const monthly = planBullets(matrix.lite, matrix.free, {
      t: translate, formatCount: (v: number) => Number(v).toLocaleString('en-US'), limit: 6, yearly: false,
    }).join(' | ')
    const annual = planBullets(matrix.lite, matrix.free, {
      t: translate, formatCount: (v: number) => Number(v).toLocaleString('en-US'), limit: 6, yearly: true,
    }).join(' | ')

    const limit = phpLimit('lite', 'signed_submissions_limit') as number

    expect(monthly).toContain(String(limit))
    expect(annual).toContain(Number(limit * 12).toLocaleString('en-US'))
    expect(annual).not.toBe(monthly)
  })

  it('still fits the modal card at six bullets on every tier', () => {
    // The modal shows three cards side by side in a dialog. Anything that
    // pushes a tier past the cap silently drops its last bullet.
    for (const key of ['lite', 'basic', 'pro']) {
      for (const yearly of [false, true]) {
        const index = MARKETING_TIER_ORDER.indexOf(key)
        const previous = index > 0 ? matrix[MARKETING_TIER_ORDER[index - 1]] : null
        const bullets = planBullets(matrix[key], previous, {
          t: translate, formatCount: (v: number) => Number(v).toLocaleString('en-US'), limit: 6, yearly,
        })
        expect(bullets.length, `${key} ${yearly ? 'yearly' : 'monthly'}`).toBeLessThanOrEqual(6)
        expect(bullets.length, `${key} ${yearly ? 'yearly' : 'monthly'}`).toBeGreaterThan(0)
      }
    }
  })

  it('shows the footnote that explains what one unit buys', () => {
    // The modal has no "included in every plan" band, so without this line the
    // only place the meter is defined is a page the visitor has left.
    expect(modalSource).toContain("t('pricing.subscription.meter_footnote')")
    for (const [name, bundle] of [['he', hebrew], ['en', english]] as const) {
      expect(typeof (bundle as any).pricing.subscription.meter_footnote,
        `meter_footnote missing from ${name}.json`).toBe('string')
    }
  })
})

describe('the meter is documents, and says so in one voice', () => {
  // Three different words for one billing unit shipped simultaneously: the
  // cards said "signed documents", the pricing band said "signature
  // allowance", and the wall a user actually hit said "signed responses".
  // A visitor could read all three on one screen and reasonably conclude they
  // were three different limits.
  const strings = (bundle: any) => JSON.stringify([
    bundle.pricing.plans.quotas,
    bundle.pricing.faq.items.signed_docs,
    bundle.pricing.subscription.meter_footnote,
  ])

  it('never bills per signature in customer-facing copy', () => {
    expect(strings(hebrew)).not.toMatch(/מכסת החתימות|כל חתימה נספרת/)
    expect(strings(english)).not.toMatch(/signature allowance|each signature counts/i)
  })

  it('defines a signing step, in both locales', () => {
    // "Up to 5 steps" does not read as "5 signers" to anybody, and the cap
    // counts approvers and CC recipients too. Left undefined it is the one
    // number in the comparison a buyer can misread in their own favour.
    expect(hebrew.pricing.compare.notes.participants).toContain('שלב בסבב = חותם, מאשר, מאשר קבלה או נמען עותק')
    expect(english.pricing.compare.notes.participants).toMatch(/CC recipient/i)
  })

  it('is surfaced on the pricing page, in the FAQ and in the comparison', () => {
    // The FAQ answers what a signed document is; the comparison table's
    // footnotes repeat the unit rule and define the signing step.
    expect(hebrew.pricing.faq.items.signed_docs.answer).toContain('מסמך אחד נספר כיחידה אחת במכסה')
    expect(hebrew.pricing.compare.notes.signed).toContain('מסמך אחד = יחידה אחת במכסה')
    expect(hebrew.pricing.compare.notes.participants).toContain('מסמך אחד נשאר יחידה אחת')
    const page = readFileSync(resolve(clientRoot, 'pages/pricing.vue'), 'utf8')
    expect(page).toContain('<PricingCompare')
    expect(page).toContain("id: 'faq-signed-docs'")
    expect(JSON.stringify(hebrew.pricing)).not.toContain('אינם נספרים במכסת החתימות')
  })
})

describe('every pricing FAQ answer is actually reachable', () => {
  // A question can be written, translated into both locales, and never
  // rendered: pages/pricing.vue lists the items it shows one by one, so an
  // added key is invisible until someone remembers to add it there too. It
  // also feeds the FAQPage JSON-LD, so a missed entry is a missed rich result.
  it('renders every pricing.faq.items key defined in he.json', () => {
    const page = readFileSync(resolve(clientRoot, 'pages/pricing.vue'), 'utf8')

    for (const key of Object.keys(hebrew.pricing.faq.items)) {
      expect(page, `pricing.faq.items.${key} is translated but never rendered`)
        .toContain(`pricing.faq.items.${key}.question`)
    }
  })
})

describe('upgradeNudgeBullets', () => {
  const formatCount = (value: number) => Number(value).toLocaleString('en-US')
  const nudge = (from: string, to: string) =>
    upgradeNudgeBullets(matrix[to], matrix[from] ?? null, { t: translate, formatCount })

  const LADDER = [
    ['free', 'lite'],
    ['lite', 'basic'],
    ['basic', 'pro'],
  ] as const

  it('leads with the signed-document meter on every rung', () => {
    // Signatures are what Formy bills on and the reason anyone outgrows their
    // plan, so the allowance is the first thing the nudge says. Burying it
    // under a feature list was the original mistake this file now prevents.
    for (const [from, to] of LADDER) {
      const [first] = nudge(from, to)

      expect(first, `${from} -> ${to} must lead with the meter`).toContain(
        formatCount(matrix[to].signedLimit),
      )
    }
  })

  it('quotes the tier being sold, not the one being left', () => {
    for (const [from, to] of LADDER) {
      // Word-bounded: 5 is a substring of 25, and a naive contains() would
      // pass for the wrong reason.
      const current = new RegExp(`\\b${formatCount(matrix[from].signedLimit)}\\b`)

      expect(nudge(from, to).join(' | ')).not.toMatch(current)
    }
  })

  it('only sells what the next tier actually unlocks', () => {
    // "Upgrade for a feature you already have" is the fastest way to make an
    // upsell feel like spam.
    for (const [from, to] of LADDER) {
      // The pricing card for the tier they are on: whatever it already
      // promises them must not reappear as a reason to pay more.
      const alreadyOwned = cardFor(from).bullets

      for (const bullet of nudge(from, to)) {
        expect(alreadyOwned, `${to} bullet "${bullet}" is already in ${from}`).not.toContain(bullet)
      }
    }
  })

  it('sells Basic on Morning now that customers can connect it', () => {
    const line = nudge('lite', 'basic').join(' | ')

    expect(line).toContain(translate('pricing.plans.features.morning_integration'))
    expect(nudge('lite', 'basic')[1]).toBe(translate('pricing.plans.features.morning_integration'))
    expect(line).toContain(translate('pricing.plans.features.analytics'))
    expect(line).not.toContain(translate('pricing.plans.features.bulk_send'))
  })

  it('does not withhold Morning from nudges after switch-on', () => {
    expect(NUDGE_WITHHELD_CAPABILITIES).toEqual([])
    expect(nudge('lite', 'basic').join(' | ')).toContain(translate('pricing.plans.features.morning_integration'))
    expect(bulletsFor('basic')).toContain(translate('pricing.plans.features.morning_integration'))
    expect(translate('pricing.plans.features.morning_integration')).not.toContain('עוד לא נפתח')
  })

  it('sells bulk send on Lite, the tier that now unlocks it', () => {
    expect(nudge('free', 'lite').join(' | ')).toContain(translate('pricing.plans.features.bulk_send'))
  })

  it('does not headline Pro with a workspace allowance nobody markets', () => {
    // `quotaBullets` emits no workspaces line at all, so a nudge that promises
    // "unlimited workspaces" would be selling something the pricing page never
    // mentions — and would be the only surface saying it.
    expect(nudge('basic', 'pro').join(' | ')).not.toMatch(/מרחב|workspace/i)
  })

  it('returns nothing for a tier that only lifts ceilings', () => {
    // Enterprise unlocks no new capability flag. Rather than emit "unlimited X,
    // unlimited Y, unlimited Z", it returns empty so the caller can fall back
    // to copy written for a sales conversation.
    expect(nudge('pro', 'enterprise')).toEqual([])
  })

  it('keeps the line short enough for a sidebar card', () => {
    for (const [from, to] of LADDER) {
      expect(nudge(from, to).length).toBeLessThanOrEqual(3)
    }
  })

  it('treats a missing current tier as owning nothing', () => {
    // A workspace whose plan flag has not resolved yet still gets a coherent
    // offer instead of an empty card.
    expect(upgradeNudgeBullets(matrix.lite, null, { t: translate, formatCount }).length).toBeGreaterThan(0)
  })
})

describe('formatBulletList', () => {
  it('joins Hebrew with the conjunction the language actually uses', () => {
    // Hebrew glues the vav to the next word, but takes a maqaf before a digit.
    // Hand-rolled joining gets one of those two cases wrong every time.
    expect(formatBulletList(['אנליטיקה', 'שליחה מרוכזת'], 'he')).toBe('אנליטיקה ושליחה מרוכזת')
    expect(formatBulletList(['אנליטיקה', '30 יצירות'], 'he')).toBe('אנליטיקה ו-30 יצירות')
  })

  it('does not end the line with a period', () => {
    // A Latin word at the logical end of an RTL line pushes a trailing period
    // to the visually wrong side, so the line simply does not take one.
    const line = formatBulletList(['הסרת המיתוג של Formy'], 'he')

    expect(line.endsWith('.')).toBe(false)
  })

  it('survives a locale Intl cannot parse', () => {
    expect(formatBulletList(['א', 'ב'], 'not-a-locale')).toContain('א')
  })

  it('returns an empty string for no bullets', () => {
    expect(formatBulletList([], 'he')).toBe('')
  })
})

describe('the pricing card carries four lines, each gated on the matrix', () => {
  const formatCount = (value: number) => Number(value).toLocaleString('en-US')
  const lines = (tier: any) => planCardLines(tier, { t: translate, formatCount })
  const line = (key: string, params: Record<string, unknown> = {}) => translate(`pricing.cards.lines.${key}`, params)
  const without = (key: string, feature: string) => ({ ...matrix[key], features: { ...matrix[key].features, [feature]: false } })

  it('gives every sold card exactly four lines on both cycles', () => {
    for (const card of [...cards, ...yearlyCards]) {
      if (card.isContactSales) {
        expect(card.lines).toEqual([])
        continue
      }
      expect(card.lines, card.key).toHaveLength(4)
    }
  })

  it('reads the four lines the approved cards show, from the matrix', () => {
    expect(lines(matrix.free)).toEqual([
      line('signed_month', { count: formatCount(matrix.free.signedLimit) }),
      line('forms_responses'),
      line('signature_round'),
      line('ai_forms'),
    ])
    expect(lines(matrix.lite)).toEqual([
      line('signed_month', { count: formatCount(matrix.lite.signedLimit) }),
      line('remove_branding'),
      line('file_upload'),
      line('bulk_send'),
    ])
    expect(lines(matrix.basic)).toEqual([
      line('signed_month', { count: formatCount(matrix.basic.signedLimit) }),
      line('seats', { count: formatCount(matrix.basic.includedSeats) }),
      line('analytics'),
      line('integrations'),
    ])
    expect(lines(matrix.pro)).toEqual([
      line('signed_month', { count: formatCount(matrix.pro.signedLimit) }),
      line('seats', { count: formatCount(matrix.pro.includedSeats) }),
      line('custom_code'),
      line('priority_support'),
    ])
  })

  it('quotes the monthly allowance on both cycles, never a pooled year', () => {
    // The annual pooling is stated in the FAQ and the comparison; the card
    // number is the one a visitor compares across the four.
    const yearlyLite = yearlyCards.find(card => card.key === 'lite')!
    expect(yearlyLite.lines[0]).toBe(line('signed_month', { count: formatCount(matrix.lite.signedLimit) }))
    expect(yearlyLite.lines.join(' ')).not.toContain(formatCount(matrix.lite.signedLimit * 12))
  })

  it('withdraws a line whose flag the matrix switches off, without promoting another', () => {
    expect(lines(without('lite', 'bulk_send'))).not.toContain(line('bulk_send'))
    expect(lines(without('lite', 'bulk_send'))).toHaveLength(3)
    expect(lines(without('basic', 'pro_integrations'))).not.toContain(line('integrations'))
    expect(lines(without('basic', 'team_invites'))).not.toContain(line('seats', { count: formatCount(matrix.basic.includedSeats) }))
    expect(lines(without('pro', 'custom_smtp'))).not.toContain(line('custom_code'))
    expect(lines(without('free', 'signing_flows'))).not.toContain(line('signature_round'))
    expect(lines(without('free', 'ai_generation'))).not.toContain(line('ai_forms'))
    expect(lines({ ...matrix.free, forms: 3 })).not.toContain(line('forms_responses'))
    expect(lines({ ...matrix.pro, signedLimit: null })[0]).toBe(line('signed_unlimited'))
  })

  it('keeps each hyphenated Hebrew prefix with its Latin word in the copy', () => {
    expect(line('integrations')).toContain('ל-Slack')
    expect(line('integrations')).toContain('ו-Telegram')
    expect(line('custom_code')).toContain('ו-CSS')
    expect(line('custom_code')).toContain('ו-SMTP')
  })

  it('sells the contact-priced tier on the ceilings it removes', () => {
    expect(unlimitedAxes(matrix.enterprise, { t: translate })).toEqual([
      translate('pricing.cards.strip.axes.signed'),
      translate('pricing.cards.strip.axes.seats'),
      translate('pricing.cards.strip.axes.storage'),
    ])
    expect(unlimitedAxes(matrix.pro, { t: translate })).toEqual([])
    expect(cards.find(card => card.key === 'enterprise')!.unlimitedAxes.length).toBe(3)
  })

  it('claims unlimited forms and responses on every plan only while every plan leaves them unmetered', () => {
    expect(formsAndResponsesUnlimitedOnEveryPlan(matrix)).toBe(true)
    expect(formsAndResponsesUnlimitedOnEveryPlan({ ...matrix, free: { ...matrix.free, forms: 3 } })).toBe(false)
    expect(formsAndResponsesUnlimitedOnEveryPlan({ ...matrix, pro: { ...matrix.pro, submissions: 1000 } })).toBe(false)
    expect(formsAndResponsesUnlimitedOnEveryPlan({})).toBe(false)
  })
})
