/**
 * plan-marketing — the single source of truth for how a plan is *described* to
 * a visitor, on every surface that sells one.
 *
 * The problem this solves: the pricing page, the homepage pricing block and the
 * in-app upgrade modal each used to carry their own hand-written bullet list.
 * Every change to `api/config/plans.php` therefore had to be mirrored into
 * three files by hand, and it wasn't — `ai_generation` (a paid feature since
 * Lite) appeared on none of them, and `signing_flows` / `morning_integration`
 * (Unlimited-only) appeared on none of them either.
 *
 * So nothing here is hand-written per tier. Bullets are *derived* from the
 * normalized tier objects produced by `usePlanMatrix()` — which are themselves
 * fed by the public plan matrix the backend enforces against:
 *
 *   - quota bullets read the numeric limits (forms, signed submissions, upload…)
 *   - capability bullets are emitted for feature flags that flip from `false`
 *     on the previous tier to `true` on this one
 *
 * Consequence: adding a feature flag to `plans.php` makes it show up on the
 * plan that unlocks it, on all three surfaces, with no frontend change. A flag
 * we have no label for is skipped rather than rendered as a raw key.
 *
 * Pure functions only (no Vue, no network) so the copy a customer reads before
 * paying is unit-testable on its own.
 */
import { planFeatureFor } from '../plan/feature-gates.js'

/** Ascending ladder. Anything outside this list is not sold. */
export const MARKETING_TIER_ORDER = ['free', 'lite', 'basic', 'pro', 'enterprise']

/**
 * The configuration endpoint saves at most this many participants in one
 * signing round, whatever the plan allows. A `null` plan limit therefore never
 * reads as "unlimited" on a pricing surface: it reads as this number.
 */
export const SIGNING_PARTICIPANT_SAVE_LIMIT = 20

/**
 * The axes restated on every card, above the divider.
 *
 * Why a separate block at all: bullets are emitted only where something
 * *changes*, which is right for capabilities and wrong for the numbers a buyer
 * sizes a plan against. Under that rule the signed-document allowance was the
 * only line repeated on all five cards — it is the meter, so it was exempted —
 * and every other quota appeared once and vanished. The ladder therefore read
 * as "pay more, sign more", which is both a thinner offer than we actually
 * sell and the axis we least want to compete on.
 *
 * So the comparable axes are lifted out of the bullet list and repeated on
 * every card, the way the local market presents them. Signed documents becomes
 * one number among five rather than the whole story, and the two rows we never
 * showed at all — unlimited forms and unlimited contacts — land on every card,
 * where they answer the metered "1 template / 50 contacts" rows a visitor has
 * just been reading on a competitor's page.
 *
 * Ordered as a buyer compares them: what the plan meters first, then what it
 * refuses to meter, then the team and the AI allowance.
 */
const headlineQuotaRows = (tier, { t, formatCount, yearly }) => {
  const rows = [signedRow(tier, { t, formatCount, yearly })]

  rows.push(isUnlimited(tier.forms)
    ? t('pricing.plans.quotas.forms_unlimited')
    : t('pricing.plans.quotas.forms', { count: formatCount(tier.forms) }))

  // Contacts are a capability flag with no numeric ceiling anywhere in the
  // matrix, so the row is "unlimited" or absent — never a number.
  if (isOn(tier, 'contacts')) {
    rows.push(t('pricing.plans.quotas.contacts_unlimited'))
  }

  if (isUnlimited(tier.includedSeats)) {
    rows.push(t('pricing.plans.quotas.seats_unlimited'))
  } else if (tier.includedSeats === 1) {
    // Hebrew has no "1 users": the plural string reads as broken text at one,
    // which is exactly the tier where most visitors start.
    rows.push(t('pricing.plans.quotas.seats_one'))
  } else if (tier.includedSeats > 1) {
    rows.push(t('pricing.plans.quotas.seats', { count: formatCount(tier.includedSeats) }))
  }

  if (isUnlimited(tier.aiGenerations)) {
    rows.push(t('pricing.plans.quotas.ai_generations_unlimited'))
  } else if (tier.aiGenerations > 0) {
    rows.push(t('pricing.plans.quotas.ai_generations', { count: formatCount(tier.aiGenerations) }))
  }

  return rows
}

/**
 * The comparable axes, for the surface that renders them as their own block.
 *
 * @param {object} tier normalized tier from `usePlanMatrix()`
 * @param {object} options
 * @param {(key: string, params?: object) => string} options.t
 * @param {(value: number) => string} [options.formatCount]
 * @param {boolean} [options.yearly]
 * @returns {string[]}
 */
export function planQuotaRows(tier, { t, formatCount = String, yearly = false } = {}) {
  if (!tier) return []

  return headlineQuotaRows(tier, { t, formatCount, yearly })
}

/**
 * Capability bullets, in the order a buyer cares about them.
 *
 * `features` lists the plan flags a bullet stands for. A bullet is emitted on
 * the first tier where *all* of its flags are on and at least one of them was
 * off on the tier below — that is what makes grouped lines ("SEO, הפניה
 * אחרי שליחה ושדות מוסתרים") land on one card instead of being smeared across
 * several. `key` is the i18n key under `pricing.plans.features`.
 */
const CAPABILITY_BULLETS = [
  // Ranked first among the Lite unlocks: it is the capability the entry paid
  // tier is now bought for, and the list is truncated from the bottom, so a
  // headline declared late is a headline that silently disappears.
  { key: 'bulk_send', features: ['bulk_send'] },
  // Sold with bulk send, on its plan feature (planFeatureFor): the same list,
  // but Formy creates the responses itself (receipts, certificates) instead
  // of mailing links.
  { key: 'batch_fill', features: [planFeatureFor('batch_fill')] },
  { key: 'remove_branding', features: ['remove_branding'] },
  // The brand that replaces Formy's rides on the same plan feature: a PDF
  // letterhead, and one workspace brand that every form starts on.
  { key: 'brand_letterhead', features: ['remove_branding'] },
  { key: 'file_upload', features: ['file_upload'] },
  // Gated on uploads, like a picture of a signature (FIELD_KEY_FEATURE_MAP).
  { key: 'signature_stamp', features: ['file_upload'] },
  { key: 'form_controls', features: ['seo_meta', 'redirect_url', 'secret_input'] },
  { key: 'email_controls', features: ['email_appearance', 'email_advanced_recipients'] },
  { key: 'generated_ids', features: ['generated_ids'] },
  { key: 'database_fields_update', features: ['database_fields_update'] },
  // Order matters within a tier: a card can run out of room, and what it drops
  // should be the least persuasive line, not whichever happened to be declared
  // last. Morning and the analytics that arrive with the seat bundle are what
  // Basic is bought for once bulk send sits below it.
  { key: 'morning_integration', features: ['morning_integration'] },
  { key: 'analytics', features: ['analytics'] },
  { key: 'team_invites', features: ['team_invites'] },
  // Ahead of the controls bundle it shares a flag with: a respondent who stops
  // halfway and comes back on another device is a reason to buy, while partial
  // submissions and IP tracking are settings a buyer finds once they are in.
  { key: 'save_and_continue', features: ['partial_submissions'] },
  { key: 'submission_controls', features: ['partial_submissions', 'ip_tracking', 'editable_submissions'] },
  { key: 'pro_integrations', features: ['pro_integrations'] },
  { key: 'custom_code_smtp', features: ['custom_code', 'custom_css', 'custom_smtp'] },
  { key: 'priority_support', features: ['priority_support'] },
  { key: 'sso', features: ['sso'] },
]

const isOn = (tier, feature) => tier?.features?.[feature] === true

/**
 * Capabilities that are on every tier, and so can never be emitted by the
 * "unlocked here" rule above — a bullet only renders on the tier that flips a
 * flag, and these were never off.
 *
 * They belong on the entry card because "what do I get for nothing?" is the
 * question the Free tier has to answer, and answering it with quota numbers
 * undersells the thing people come here for.
 *
 * The list is deliberately specific rather than summarised. It used to be two
 * lines — a signature line and one bundling "signer identity verification and
 * an evidence chain" — which compressed the strongest part of the product into
 * copy a reader skims. The local incumbent sells one-time-code verification,
 * the signature trail and the embeddable link as separate headline bullets on
 * its ₪158 tier, and signature refusal on its top tier. We give all four away
 * on Free, so they are named here one per line, in their words, on the card
 * that costs nothing.
 *
 * Each entry may declare `features` it depends on, so a flag switched off in
 * the backend silently withdraws the claim instead of leaving the card lying.
 *
 * Every line here is a shipped capability, not a roadmap item:
 *   signing_round        SigningFlowService, routed one step after another in
 *                        the order the editor saves (SigningFlowBuilder
 *                        renumbers every step); no customer surface offers
 *                        parallel steps, so the bullet never claims them
 *   signer_otp           SignerVerificationController + SignerIdentityCodeMail
 *                        — an *email* code on the Free card this bullet sits
 *                        on. A code goes by SMS only from Lite, on a step set
 *                        to SMS, to a number with recorded permission
 *                        (SignerIdentityVerifier), and in no case does it prove
 *                        identity: that is the claim a regulated buyer would
 *                        rely on (scripts/check-commercial-claims.sh)
 *   evidence_trail       SigningChainEvidence + the public verifier
 *   signer_tracking      SigningTimeline.vue + ProcessSigningReminders
 *   decline_with_reason  FormSubmissionParticipant::STATUS_DECLINED with the
 *                        signer's `decision_comment`
 *   signed_copies        DeliverSignedCopiesJob + OutcomeRecipients: when a
 *                        round completes, the signed PDF goes to everyone it
 *                        invited, the owner and the respondent, on by default
 *                        (`send_signed_copy`). It needs the PDF service, which
 *                        production always runs (FORMY_PDF_ENABLED in
 *                        service_common.tf); a file too big to attach arrives
 *                        as a download link
 *   share_embed_qr       public form links, the embed SDK and FormQrCode.vue
 *   response_summary     FormSummary.vue behind the free `response_summary`
 *                        feature — per-question aggregation of the owner's own
 *                        answers. Distinct from the paid `analytics` bullet,
 *                        which is views/completion/traffic.
 */
const BASELINE_BULLETS = [
  { key: 'digital_signature' },
  { key: 'signing_round', features: ['signing_flows'] },
  { key: 'signer_otp', features: ['identity_verification'] },
  { key: 'evidence_trail', features: ['evidence_chain'] },
  { key: 'signer_tracking', features: ['signing_flows'] },
  { key: 'decline_with_reason', features: ['signing_flows'] },
  { key: 'signed_copies', features: ['signing_flows'] },
  { key: 'share_embed_qr' },
  { key: 'response_summary', features: ['response_summary'] },
]

/** The baseline lines this tier can honestly make. */
const baselineBullets = (tier) => BASELINE_BULLETS.filter(
  ({ features = [] }) => features.every((feature) => isOn(tier, feature)),
)

/** Capability bullets this tier unlocks that the tier below it does not have. */
const newCapabilities = (tier, previousTier) => CAPABILITY_BULLETS.filter(({ features }) => (
  features.every((feature) => isOn(tier, feature))
  && features.some((feature) => !isOn(previousTier, feature))
))

const isUnlimited = (value) => value === null || value === undefined

/**
 * Quota bullets. Only the numbers a buyer actually compares — a card that
 * lists every limit is a spec sheet, not an offer.
 *
 * Quotas that are unlimited on *every* tier (so they differentiate nothing) are
 * not worth a line; quotas that become unlimited here are, because "ללא הגבלה"
 * is the reason someone moves up.
 */
/**
 * Signed documents this tier gives you, phrased for the billing cycle the
 * visitor is currently looking at.
 *
 * The matrix declares one number, per month. An annual subscription pools
 * twelve months of it, and saying "25 a month" to someone reading annual
 * prices understates the offer by a factor of twelve — the pooling is the
 * reason to pay annually, so it has to be the number on the card.
 */
const signedRow = (tier, { t, formatCount, yearly }) => {
  if (isUnlimited(tier.signedLimit)) {
    return t('pricing.plans.quotas.signed_unlimited')
  }

  // Free has no billing period to pool across; it simply resets with the
  // calendar month, on both toggle positions.
  const pools = yearly && tier.signedWindow === 'period'

  return pools
    ? t('pricing.plans.quotas.signed_yearly_pool', { count: formatCount(tier.signedLimit * 12) })
    : t('pricing.plans.quotas.signed_monthly', { count: formatCount(tier.signedLimit) })
}

/** True when a quota is worth a line: it is the entry card, or the number moved. */
const changed = (value, previousValue, previousTier) => previousTier === null
  || previousTier === undefined
  || value !== previousValue

/**
 * Quota lines that are not one of the repeated headline axes: ceilings that
 * *lift* somewhere up the ladder, so they read as an unlock rather than as a
 * number to compare.
 *
 * `omitHeadline` is what lets one builder feed two layouts. A pricing card
 * renders the headline axes as their own block and passes `true`; the in-app
 * upgrade modal has no such block and passes `false`, so it keeps quoting the
 * allowance, the AI meter and the seat bundle inline the way it always has.
 */
const quotaBullets = (tier, previousTier, { t, formatCount, yearly, omitHeadline }) => {
  const bullets = []

  if (!omitHeadline) {
    if (changed(tier.forms, previousTier?.forms, previousTier)) {
      bullets.push(isUnlimited(tier.forms)
        ? t('pricing.plans.quotas.forms_unlimited')
        : t('pricing.plans.quotas.forms', { count: formatCount(tier.forms) }))
    }

    // The signed-document allowance is the meter, so it is restated on every
    // card even when it is the same shape as the one below.
    bullets.push(signedRow(tier, { t, formatCount, yearly }))

    // The AI allowance is a number that changes on every tier, so it sells the
    // ladder in a way a yes/no flag cannot.
    if (isUnlimited(tier.aiGenerations)) {
      if (!isUnlimited(previousTier?.aiGenerations)) {
        bullets.push(t('pricing.plans.quotas.ai_generations_unlimited'))
      }
    } else if (tier.aiGenerations > 0 && tier.aiGenerations !== previousTier?.aiGenerations) {
      bullets.push(t('pricing.plans.quotas.ai_generations', { count: formatCount(tier.aiGenerations) }))
    }

    // Seats are only news where the bundle grows. "1 seat" on the entry cards is
    // a limitation, not an offer, and belongs in the comparison table.
    if (isUnlimited(tier.includedSeats)) {
      if (!isUnlimited(previousTier?.includedSeats)) {
        bullets.push(t('pricing.plans.quotas.seats_unlimited'))
      }
    } else if (tier.includedSeats > 1 && tier.includedSeats !== previousTier?.includedSeats) {
      bullets.push(t('pricing.plans.quotas.seats', { count: formatCount(tier.includedSeats) }))
    }
  }

  // Only worth a line on the tier that removes the cap; repeating "30 שדות"
  // on three cards in a row tells a buyer nothing about the difference.
  if (isUnlimited(tier.fieldsPerForm) && !isUnlimited(previousTier?.fieldsPerForm)) {
    bullets.push(t('pricing.plans.quotas.fields_unlimited'))
  }

  // A second workspace is a real unlock (Pro is where the cap comes off) and
  // was previously derived by nothing, so the tier that grants it never said
  // so on any surface.
  if (isUnlimited(tier.workspaces) && previousTier && !isUnlimited(previousTier.workspaces)) {
    bullets.push(t('pricing.plans.quotas.workspaces_unlimited'))
  }

  if (isUnlimited(tier.storageMb) && !isUnlimited(previousTier?.storageMb)) {
    bullets.push(t('pricing.plans.quotas.storage_unlimited'))
  }

  // A null plan limit does not remove the configuration endpoint's row cap.
  const signingParticipantSaveLimit = SIGNING_PARTICIPANT_SAVE_LIMIT
  if (isUnlimited(tier.maxSigningSteps)) {
    if (!isUnlimited(previousTier?.maxSigningSteps)) {
      bullets.push(t('pricing.plans.quotas.signing_steps_unlimited', { count: formatCount(signingParticipantSaveLimit) }))
    }
  } else if (changed(tier.maxSigningSteps, previousTier?.maxSigningSteps, previousTier)) {
    bullets.push(t('pricing.plans.quotas.signing_steps', { count: formatCount(tier.maxSigningSteps) }))
  }

  if (isOn(tier, 'file_upload') && !isUnlimited(tier.uploadMb)
    && (!isOn(previousTier, 'file_upload') || changed(tier.uploadMb, previousTier?.uploadMb, previousTier))) {
    bullets.push(t('pricing.plans.quotas.upload', { count: formatCount(tier.uploadMb) }))
  }

  return bullets
}

/**
 * The custom-domain line, ranked among the capabilities rather than with the
 * other quotas.
 *
 * It reads like a quota (0 → 1 → unlimited) but behaves like a nice-to-have
 * unlock, and quota bullets all sort ahead of capability bullets. When the
 * domain moved down to Basic it therefore jumped the queue and pushed "invite
 * teammates" off the card — on the tier whose whole reason for existing is a
 * three-seat bundle.
 *
 * It sits directly after `team_invites`: a business putting forms on its own
 * domain is a stronger reason to be on this tier than Slack/Discord/Telegram
 * integrations, which skew technical and global, but a weaker one than the
 * seats and analytics the tier is bought for.
 */
const CUSTOM_DOMAIN_RANKED_AFTER = 'team_invites'

const customDomainBullets = (tier, previousTier, { t, customDomainsAvailable }) => {
  const unlimited = isUnlimited(tier.customDomains)
  if (unlimited && isUnlimited(previousTier?.customDomains)) return []
  if (!unlimited && !(tier.customDomains > 0 && tier.customDomains !== previousTier?.customDomains)) return []

  const entitlement = t(unlimited
    ? 'pricing.plans.quotas.custom_domains_unlimited'
    : 'pricing.plans.quotas.custom_domains')
  const availabilityKey = customDomainsAvailable === false
    ? 'pricing.plans.quotas.custom_domains_unavailable'
    : 'pricing.plans.quotas.custom_domains_unconfirmed'

  return [customDomainsAvailable === true
    ? entitlement
    : t(availabilityKey, { entitlement })]
}

/**
 * Capability labels for this tier, with the custom-domain line spliced in at
 * its ranked position.
 */
const capabilityBulletsWithDomain = (tier, previousTier, { t, customDomainsAvailable }) => {
  const capabilities = newCapabilities(tier, previousTier)
  const domain = customDomainBullets(tier, previousTier, { t, customDomainsAvailable })
  const labels = capabilities.map((bullet) => capabilityLabel(bullet, tier, { t }))

  if (!domain.length) return labels

  const anchor = capabilities.findIndex(({ key }) => key === CUSTOM_DOMAIN_RANKED_AFTER)
  // No anchor on this tier (Pro and Enterprise unlock the domain without
  // unlocking team invites), so it goes to the end of that tier's list.
  const at = anchor === -1 ? labels.length : anchor + 1

  return [...labels.slice(0, at), ...domain, ...labels.slice(at)]
}

const capabilityLabel = ({ key }, tier, { t }) => t(`pricing.plans.features.${key}`)

/**
 * Capabilities a tier includes that the in-app nudge does not sell.
 *
 * Empty while every Basic unlock shown in the nudge can be used by customers.
 */
export const NUDGE_WITHHELD_CAPABILITIES = Object.freeze([])

/**
 * The line an in-app upgrade nudge shows under "שדרגו ל…".
 *
 * Deliberately *not* `planBullets().slice(0, 3)`. A pricing card answers "is
 * this plan enough for me?", so it leads with quota numbers. A nudge has one
 * line to answer a different question — "why would I move?" — and three
 * numbers in a row do not answer it.
 *
 * So it leads with the meter (signed documents: what Formy actually bills on,
 * and the ceiling a workspace hits first) and follows with the capabilities
 * this tier unlocks, in the same buyer-priority order the pricing cards use,
 * less `NUDGE_WITHHELD_CAPABILITIES`. That ordering is why Basic's nudge sells
 * the analytics and the seat bundle the tier is bought for, rather than
 * whichever flag happens to read well.
 *
 * A tier that unlocks no new capability flag lifts ceilings instead (the
 * contact-sales tier does exactly that), and gets an empty list: there is no
 * derived line worth reading, so the caller supplies the contact copy.
 *
 * @param {object} tier normalized tier being offered
 * @param {object|null} previousTier the workspace's current tier
 * @param {object} options
 * @param {(key: string, params?: object) => string} options.t
 * @param {(value: number) => string} [options.formatCount]
 * @param {number} [options.limit] max bullets to return
 * @returns {string[]}
 */
export function upgradeNudgeBullets(tier, previousTier, { t, formatCount = String, limit = 3 } = {}) {
  if (!tier) return []

  // A null current tier means "owns nothing yet" — a workspace whose plan flag
  // has not resolved should still get a coherent offer, not an empty card.

  const capabilities = newCapabilities(tier, previousTier)
    .filter(({ key }) => !NUDGE_WITHHELD_CAPABILITIES.includes(key))
  if (!capabilities.length) return []

  return [
    // In-app the reader is on a live subscription, not choosing a cycle, so the
    // allowance is quoted monthly rather than pooled across an annual period.
    signedRow(tier, { t, formatCount, yearly: false }),
    ...capabilities.map((bullet) => capabilityLabel(bullet, tier, { t })),
  ].slice(0, limit)
}

/**
 * Join bullets into one readable line.
 *
 * `Intl` is used rather than a hand-rolled join because Hebrew's conjunction is
 * a prefix letter with a spelling rule: it glues to a Hebrew word ("ושליחה")
 * but takes a maqaf before a digit or a Latin word ("ו-30", "ו-SMTP").
 *
 * No trailing period: a run-on Latin word at the end of an RTL line ("…של
 * Formy.") pushes the period onto the wrong side, and a list does not need one.
 */
export function formatBulletList(bullets, locale = 'he') {
  if (!bullets?.length) return ''

  try {
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(bullets)
  } catch {
    return bullets.join(', ')
  }
}

/**
 * Bullets for one tier: quotas first (they answer "is this enough for me?"),
 * then the capabilities this tier unlocks over the one below it.
 *
 * @param {object} tier normalized tier from `usePlanMatrix()`
 * @param {object|null} previousTier the tier one step down the ladder
 * @param {object} options
 * @param {(key: string, params?: object) => string} options.t i18n translator
 * @param {(value: number) => string} [options.formatCount]
 * @param {number} [options.limit] max bullets to return
 * @param {boolean} [options.yearly] whether the visitor is viewing annual prices
 * @param {boolean|null} [options.customDomainsAvailable=null] reported service availability, separate from entitlement
 * @returns {string[]}
 */
export function planBullets(tier, previousTier, {
  t,
  formatCount = String,
  limit = 9,
  yearly = false,
  omitHeadlineQuotas = false,
  customDomainsAvailable = null,
} = {}) {
  if (!tier) return []

  const bullets = [
    // Only the entry card states the baseline; on every card above it the
    // "כל מה שב…" line already carries it. It leads, because on the card that
    // costs nothing the product is the offer — the ceilings are not.
    ...(previousTier ? [] : baselineBullets(tier).map(({ key }) => t(`pricing.plans.features.${key}`))),
    ...quotaBullets(tier, previousTier, { t, formatCount, yearly, omitHeadline: omitHeadlineQuotas }),
    ...capabilityBulletsWithDomain(tier, previousTier, { t, customDomainsAvailable }),
  ]

  return bullets.slice(0, limit)
}

/**
 * The three capability lines each sold card carries under its allowance, in
 * the order the card reads them. Each line is gated on the matrix fact it
 * claims, so a flag switched off in `api/config/plans.php` withdraws the line
 * instead of leaving the card selling something the plan no longer has. A
 * withdrawn line is not replaced: the card shows fewer lines rather than a
 * weaker claim promoted into the gap.
 */
const CARD_LINES = {
  free: [
    { key: 'forms_responses', has: (tier) => isUnlimited(tier.forms) && isUnlimited(tier.submissions) },
    { key: 'signature_round', has: (tier) => isOn(tier, 'signing_flows') },
    { key: 'ai_forms', has: (tier) => isOn(tier, 'ai_generation') },
  ],
  lite: [
    { key: 'remove_branding', has: (tier) => isOn(tier, 'remove_branding') },
    { key: 'file_upload', has: (tier) => isOn(tier, 'file_upload') },
    { key: 'bulk_send', has: (tier) => isOn(tier, 'bulk_send') },
  ],
  basic: [
    { key: 'seats' },
    { key: 'analytics', has: (tier) => isOn(tier, 'analytics') },
    { key: 'integrations', has: (tier) => isOn(tier, 'pro_integrations') },
  ],
  pro: [
    { key: 'seats' },
    { key: 'custom_code', has: (tier) => ['custom_code', 'custom_css', 'custom_smtp'].every((feature) => isOn(tier, feature)) },
    { key: 'priority_support', has: (tier) => isOn(tier, 'priority_support') },
  ],
}

/** The members line: claimed only where the plan can invite a team. */
const seatsLine = (tier, { t, formatCount }) => {
  if (!isOn(tier, 'team_invites')) return null
  if (isUnlimited(tier.includedSeats)) return t('pricing.cards.lines.seats_unlimited')
  return tier.includedSeats > 1 ? t('pricing.cards.lines.seats', { count: formatCount(tier.includedSeats) }) : null
}

/**
 * The four lines under a pricing card: the signed-document allowance, then the
 * three capabilities the plan is bought for.
 *
 * The allowance is the monthly figure on both billing cycles. It is the number
 * a visitor compares across the four cards, and it never overstates what a
 * month buys; the annual pooling is stated in the FAQ and the comparison.
 *
 * @returns {string[]}
 */
export function planCardLines(tier, { t, formatCount = String } = {}) {
  if (!tier) return []

  const signed = isUnlimited(tier.signedLimit)
    ? t('pricing.cards.lines.signed_unlimited')
    : t('pricing.cards.lines.signed_month', { count: formatCount(tier.signedLimit) })

  const capabilities = (CARD_LINES[tier.key] || []).map((line) => {
    if (line.key === 'seats') return seatsLine(tier, { t, formatCount })
    return line.has(tier) ? t(`pricing.cards.lines.${line.key}`) : null
  })

  return [signed, ...capabilities].filter(Boolean)
}

/**
 * The axes a contact-priced tier removes the ceiling from, for the one line
 * that sells it. Read from the tier, so a ceiling the matrix reinstates drops
 * out of the sentence by itself.
 *
 * @returns {string[]}
 */
export function unlimitedAxes(tier, { t } = {}) {
  if (!tier) return []

  return [
    isUnlimited(tier.signedLimit) && t('pricing.cards.strip.axes.signed'),
    isUnlimited(tier.includedSeats) && t('pricing.cards.strip.axes.seats'),
    isUnlimited(tier.storageMb) && t('pricing.cards.strip.axes.storage'),
  ].filter(Boolean)
}

/**
 * True while every sold plan, Free included, leaves both forms and responses
 * unmetered: the claim the pricing page's sub line makes.
 *
 * @param {Record<string, object>} tiersByKey normalized tiers
 */
export function formsAndResponsesUnlimitedOnEveryPlan(tiersByKey) {
  const sold = MARKETING_TIER_ORDER.map((key) => tiersByKey?.[key]).filter(Boolean)
  return sold.length > 0 && sold.every((tier) => isUnlimited(tier.forms) && isUnlimited(tier.submissions))
}

/**
 * Full marketing cards for every sold tier, in ladder order.
 *
 * Prices come from the matrix rather than the copy, so an ILS change in
 * `plans.php` never leaves a stale number on the page. The Unlimited tier has
 * no self-serve price and is rendered as a contact-sales card.
 *
 * @param {object} options
 * @param {Record<string, object>} options.tiersByKey normalized tiers from `usePlanMatrix()`
 * @param {(key: string, params?: object) => string} options.t
 * @param {(value: number) => string} options.formatPrice
 * @param {(value: number) => string} [options.formatCount]
 * @param {string} [options.highlightTier] which card wears the "recommended" ribbon
 * @param {number} [options.bulletLimit]
 * @param {boolean} [options.yearly] whether the visitor is viewing annual prices
 * @param {boolean|null} [options.customDomainsAvailable=null] reported service availability
 * @returns {Array<object>}
 */
export function buildPlanCards({
  tiersByKey,
  t,
  formatPrice,
  formatCount = String,
  highlightTier = 'basic',
  bulletLimit = 10,
  yearly = false,
  customDomainsAvailable = null,
} = {}) {
  return MARKETING_TIER_ORDER.map((key, index) => {
    const tier = tiersByKey?.[key]
    if (!tier) return null

    const previousKey = MARKETING_TIER_ORDER[index - 1]
    const previousTier = previousKey ? tiersByKey?.[previousKey] : null
    const isContactSales = tier.monthly === null || tier.monthly === undefined
    const isFree = !isContactSales && Number(tier.monthly) === 0

    return {
      key,
      name: t(`pricing.plans.tiers.${key}.name`),
      tagline: t(`pricing.plans.tiers.${key}.tagline`),
      // Kept as pre-formatted strings because the pricing page turns them into
      // schema.org Offers and the cards render them verbatim.
      monthlyPrice: isContactSales ? t('pricing.plans.custom_price') : formatPrice(tier.monthly),
      yearlyPrice: isContactSales ? t('pricing.plans.custom_price') : formatPrice(tier.yearly),
      // What the card actually charges on the annual cycle. The headline is a
      // per-month figure, so without this the visitor is quoted one number and
      // billed a different one.
      yearlyTotalPrice: isContactSales ? t('pricing.plans.custom_price') : formatPrice(Number(tier.yearly) * 12),
      unit: isContactSales ? '' : t('pricing.plans.per_month'),
      isContactSales,
      isFree,
      // A yearly note only means something where the two prices differ.
      hasYearlyDiscount: !isContactSales && !isFree && Number(tier.yearly) < Number(tier.monthly),
      yearlySavingsPercent: !isContactSales && Number(tier.monthly) > 0
        ? Math.max(0, Math.floor(((tier.monthly - tier.yearly) / tier.monthly) * 100))
        : 0,
      highlighted: key === highlightTier,
      inheritsFrom: previousKey ? t(`pricing.plans.tiers.${previousKey}.name`) : null,
      // Two blocks, not one list: the axes every plan is compared on, then the
      // capabilities this plan adds over the one below it.
      quotas: planQuotaRows(tier, { t, formatCount, yearly }),
      // The one row the compact pricing ladder repeats under each plan name.
      signedQuota: signedRow(tier, { t, formatCount, yearly }),
      // The pricing card's four lines. `quotas` and `bullets` above stay as
      // they were for every other consumer.
      lines: isContactSales ? [] : planCardLines({ ...tier, key }, { t, formatCount }),
      unlimitedAxes: isContactSales ? unlimitedAxes(tier, { t }) : [],
      bullets: planBullets(tier, previousTier, {
        t,
        formatCount,
        limit: bulletLimit,
        yearly,
        omitHeadlineQuotas: true,
        customDomainsAvailable,
      }),
      ref: `pricing_${key}`,
      // Free and Unlimited have no self-serve checkout: one needs no payment,
      // the other is contract-priced.
      upgradeIntent: isFree || isContactSales ? null : key,
    }
  }).filter(Boolean)
}
