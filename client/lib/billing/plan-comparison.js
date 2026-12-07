/**
 * plan-comparison — the full comparison table on /pricing, derived from the
 * plan matrix.
 *
 * The cards carry three numbers and four lines each; everything else a buyer
 * might check before paying lives here, in one table, grouped the way the
 * product is used: quotas, team, signing, forms, branding, connections and
 * support. Nothing is hand-written per tier. A row reads the normalized tier
 * (`usePlanMatrix()`), so a limit or a flag that moves in `api/config/plans.php`
 * moves in the table with no frontend change, and a capability no tier has is
 * dropped rather than shown as a column of dashes.
 *
 * Where a cell needs a qualifier (the participant save cap, what the one-time
 * code does and does not prove, what the evidence chain checks), the row gets a
 * numbered footnote. The qualifiers the old "in every plan" checklist carried
 * inline live there now, word for word, so they stay visible.
 *
 * Pure functions only: the table a buyer reads is unit-tested on its own.
 */
import { planFeatureFor } from '../plan/feature-gates.js'
import { SIGNING_PARTICIPANT_SAVE_LIMIT } from './plan-marketing'

const isUnlimited = (value) => value === null || value === undefined
const isOn = (tier, feature) => tier?.features?.[feature] === true

/** How many members the tier can hold; `null` means uncapped. */
export function seatCapacity(tier) {
  if (tier?.features?.team_invites === false) return 1
  return typeof tier?.teamSeats === 'number' && Number.isFinite(tier.teamSeats) ? tier.teamSeats : null
}

const YES = Object.freeze({ kind: 'yes' })
const NO = Object.freeze({ kind: 'no' })
const text = (value) => ({ kind: 'text', text: value })

const featureRow = (key, flags, { note = null, label = `pricing.plans.features.${key}` } = {}) => ({
  key,
  label,
  note,
  cell: (tier) => (flags.every((flag) => isOn(tier, flag)) ? YES : NO),
})

/** Plan limits are stored in decimal megabytes; a thousand reads as a gigabyte. */
const formatStorage = (mb, formatCount) => (mb >= 1000 ? `${formatCount(mb / 1000)}GB` : `${formatCount(mb)}MB`)

const GROUPS = [
  {
    key: 'quotas',
    rows: [
      {
        key: 'signed',
        label: 'pricing.compare.rows.signed',
        note: 'signed',
        cell: (tier, { t, formatCount, yearly }) => {
          if (isUnlimited(tier.signedLimit)) return text(t('pricing.compare.values.no_quota'))
          // Free resets with the calendar month on both cycles; only a billing
          // period pools.
          const pools = yearly && tier.signedWindow === 'period'
          return text(t(pools ? 'pricing.compare.values.per_year' : 'pricing.compare.values.per_month', {
            count: formatCount(pools ? tier.signedLimit * 12 : tier.signedLimit),
          }))
        },
      },
      {
        key: 'responses',
        label: 'pricing.compare.rows.responses',
        note: 'responses',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.submissions)
          ? text(t('pricing.compare.values.unlimited'))
          : text(t('pricing.compare.values.per_month', { count: formatCount(tier.submissions) }))),
      },
      {
        key: 'forms',
        label: 'pricing.compare.rows.forms',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.forms)
          ? text(t('pricing.compare.values.unlimited'))
          : text(formatCount(tier.forms))),
      },
      {
        key: 'contacts',
        label: 'pricing.compare.rows.contacts',
        // A capability with no numeric ceiling anywhere in the matrix.
        cell: (tier, { t }) => (isOn(tier, 'contacts') ? text(t('pricing.compare.values.unlimited')) : NO),
      },
      {
        key: 'ai',
        label: 'pricing.compare.rows.ai',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.aiGenerations)
          ? text(t('pricing.compare.values.no_monthly_quota'))
          : text(formatCount(tier.aiGenerations))),
      },
      {
        key: 'fields',
        label: 'pricing.compare.rows.fields',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.fieldsPerForm)
          ? text(t('pricing.compare.values.unlimited'))
          : text(t('pricing.compare.values.up_to', { count: formatCount(tier.fieldsPerForm) }))),
      },
      {
        key: 'workspaces',
        label: 'pricing.compare.rows.workspaces',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.workspaces)
          ? text(t('pricing.compare.values.unlimited'))
          : text(formatCount(tier.workspaces))),
      },
      {
        key: 'uploads',
        label: 'pricing.compare.rows.uploads',
        cell: (tier, { t, formatCount }) => {
          if (!isOn(tier, 'file_upload')) return NO
          return isUnlimited(tier.uploadMb)
            ? text(t('pricing.compare.values.unlimited'))
            : text(t('pricing.compare.values.up_to_mb', { count: formatCount(tier.uploadMb) }))
        },
      },
      {
        key: 'storage',
        label: 'pricing.compare.rows.storage',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.storageMb)
          ? text(t('pricing.compare.values.unlimited'))
          : text(formatStorage(tier.storageMb, formatCount))),
      },
    ],
  },
  {
    key: 'team',
    rows: [
      {
        key: 'seats',
        label: 'pricing.compare.rows.seats',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.includedSeats)
          ? text(t('pricing.compare.values.no_quota'))
          : text(formatCount(tier.includedSeats))),
      },
      {
        key: 'extra_seat',
        label: 'pricing.compare.rows.extra_seat',
        cell: (tier, { t, formatPrice, extraSeatPrice, yearly }) => {
          if (isUnlimited(tier.includedSeats)) return { kind: 'na', sr: t('pricing.compare.values.not_applicable') }
          if (seatCapacity(tier) !== null) return { kind: 'no', sr: t('pricing.compare.values.no_extra_members') }
          const price = yearly ? extraSeatPrice?.yearly : extraSeatPrice?.monthly
          return text(t('pricing.compare.values.per_member', { price: formatPrice(price) }))
        },
      },
      featureRow('team_invites', ['team_invites']),
    ],
  },
  {
    key: 'signing',
    rows: [
      featureRow('digital_signature', []),
      // The signer signs over their company stamp; it rides on uploads,
      // the same plan feature as a picture of a signature.
      featureRow('signature_stamp', ['file_upload']),
      {
        key: 'participants',
        label: 'pricing.compare.rows.participants',
        note: 'participants',
        cell: (tier, { t, formatCount }) => (isUnlimited(tier.maxSigningSteps)
          ? text(t('pricing.compare.values.up_to', { count: formatCount(SIGNING_PARTICIPANT_SAVE_LIMIT) }))
          : text(formatCount(tier.maxSigningSteps))),
      },
      featureRow('signer_tracking', ['signing_flows']),
      featureRow('decline_with_reason', ['signing_flows'], { note: 'send_back' }),
      // A row label is one line; the boundary each of these two carries is
      // stated in full in its footnote.
      featureRow('signer_otp', ['identity_verification'], { note: 'otp', label: 'pricing.compare.rows.signer_otp' }),
      featureRow('evidence_trail', ['evidence_chain'], { note: 'evidence', label: 'pricing.compare.rows.evidence_trail' }),
      // Who gets the PDF, and when it does not go, is in the footnote.
      featureRow('signed_copies', ['signing_flows'], { note: 'signed_copies' }),
      featureRow('bulk_send', ['bulk_send']),
    ],
  },
  {
    key: 'forms',
    rows: [
      featureRow('ai_generation', ['ai_generation']),
      featureRow('form_controls', ['seo_meta', 'redirect_url', 'secret_input']),
      featureRow('generated_ids', ['generated_ids']),
      // Sold on bulk send's plan feature until it has a flag of its own.
      featureRow('batch_fill', [planFeatureFor('batch_fill')]),
      featureRow('database_fields_update', ['database_fields_update']),
      featureRow('response_summary', ['response_summary']),
      featureRow('analytics', ['analytics']),
      featureRow('save_and_continue', ['partial_submissions']),
      featureRow('submission_controls', ['partial_submissions', 'ip_tracking', 'editable_submissions']),
    ],
  },
  {
    key: 'branding',
    rows: [
      featureRow('remove_branding', ['remove_branding']),
      featureRow('brand_letterhead', ['remove_branding']),
      featureRow('email_controls', ['email_appearance', 'email_advanced_recipients']),
      {
        key: 'custom_domain',
        label: 'pricing.compare.rows.custom_domain',
        // Entitlement is not availability: until the service confirms it
        // serves custom domains, the row says so.
        note: ({ customDomainsAvailable }) => {
          if (customDomainsAvailable === true) return null
          return customDomainsAvailable === false ? 'custom_domain_unavailable' : 'custom_domain_unconfirmed'
        },
        // A plan with the entitlement must not show a count the service cannot
        // connect: while the switch is off its cell says so, and the note
        // explains the entitlement. Unknown availability keeps the count,
        // qualified by its own note.
        cell: (tier, { t, formatCount, customDomainsAvailable }) => {
          const entitled = isUnlimited(tier.customDomains) || tier.customDomains > 0
          if (!entitled) return NO
          if (customDomainsAvailable === false) return text(t('pricing.compare.values.unavailable_now'))
          if (isUnlimited(tier.customDomains)) return text(t('pricing.compare.values.unlimited'))
          return text(formatCount(tier.customDomains))
        },
      },
      featureRow('custom_code_smtp', ['custom_code', 'custom_css', 'custom_smtp']),
    ],
  },
  {
    key: 'connect',
    rows: [
      featureRow('share_embed_qr', []),
      featureRow('pro_integrations', ['pro_integrations']),
      featureRow('morning_integration', ['morning_integration']),
      {
        key: 'ai_assistants',
        label: 'pricing.compare.rows.ai_assistants',
        // No plan gates the MCP connection (api/config/plans.php has no key
        // for it); the installation's switch does, so without it the row is
        // dropped like any capability no tier has.
        cell: (_tier, { mcpAvailable }) => (mcpAvailable ? YES : NO),
      },
    ],
  },
  {
    key: 'support',
    rows: [
      featureRow('priority_support', ['priority_support']),
      featureRow('sso', ['sso']),
    ],
  },
]

/**
 * The comparison table: groups of rows, one cell per tier, and the numbered
 * footnotes those rows point at.
 *
 * @param {object} options
 * @param {Array<object>} options.tiers normalized tiers, in the column order
 * @param {(key: string, params?: object) => string} options.t
 * @param {(value: number) => string} [options.formatCount]
 * @param {(value: number) => string} options.formatPrice
 * @param {{monthly: number, yearly: number}} options.extraSeatPrice
 * @param {boolean} [options.yearly] the billing cycle on screen
 * @param {boolean|null} [options.customDomainsAvailable] reported service availability
 * @param {boolean} [options.mcpAvailable] whether the installation serves the MCP connection
 * @returns {{
 *   groups: Array<{key: string, title: string, rows: Array<{key: string, label: string, note: number|null, same: boolean, cells: Array<{tier: string, kind: 'yes'|'no'|'na'|'text', text?: string, sr?: string}>}>}>,
 *   notes: Array<{key: string, number: number, text: string}>,
 * }}
 */
export function buildComparisonTable({
  tiers = [],
  t,
  formatCount = String,
  formatPrice = String,
  extraSeatPrice = { monthly: 0, yearly: 0 },
  yearly = true,
  customDomainsAvailable = null,
  mcpAvailable = false,
} = {}) {
  const context = { t, formatCount, formatPrice, extraSeatPrice, yearly, customDomainsAvailable, mcpAvailable }
  const notes = []
  const noteNumber = (key) => {
    if (!key) return null
    let note = notes.find((entry) => entry.key === key)
    if (!note) {
      note = {
        key,
        number: notes.length + 1,
        text: t(`pricing.compare.notes.${key}`, { count: formatCount(SIGNING_PARTICIPANT_SAVE_LIMIT) }),
      }
      notes.push(note)
    }
    return note.number
  }

  const groups = GROUPS.map((group) => {
    const rows = group.rows
      .map((row) => ({
        row,
        cells: tiers.map((tier) => ({ tier: tier.key, ...row.cell(tier, context) })),
      }))
      // A capability no tier has is not a row; it is a column of dashes.
      .filter(({ cells }) => cells.some((cell) => cell.kind !== 'no'))
      .map(({ row, cells }) => ({
        key: row.key,
        label: t(row.label),
        note: noteNumber(typeof row.note === 'function' ? row.note(context) : row.note),
        // Identical on every plan: true of the product, not a difference.
        same: cells.every((cell) => cell.kind === cells[0].kind && cell.text === cells[0].text),
        cells,
      }))

    return { key: group.key, title: t(`pricing.compare.groups.${group.key}`), rows }
  }).filter((group) => group.rows.length)

  return { groups, notes }
}
