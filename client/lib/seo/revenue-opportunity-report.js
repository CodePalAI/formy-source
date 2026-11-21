import { ACQUISITION_CHANNELS } from '../backoffice/attribution.js'
import { LEGACY_MARKETING_REDIRECTS } from './internal-ref.js'
import { normalizePath } from './indexability-contract.js'

export const OPPORTUNITY_REPORT_VERSION = 'landing-evidence-v1'
export const COHORT_SOURCE_VERSION = 'legacy-first-touch-aggregates-v1'
export const COHORT_METRICS = Object.freeze({
  signups: 'signup_accounts',
  verified_as_of: 'verified_accounts_as_of',
  built_form_as_of: 'built_accounts_as_of',
  published_form_as_of: 'published_accounts_as_of',
  completed_response_proxy_as_of: 'completed_response_proxy_accounts_as_of',
  signed_response_proxy_as_of: 'signed_response_proxy_accounts_as_of',
  positive_payment_as_of: 'historical_positive_original_record_accounts_as_of',
  mature_d7_signups: 'mature_d7_accounts',
  built_form_d7: 'built_accounts_d7',
  signed_response_proxy_d7: 'signed_response_proxy_accounts_d7',
  positive_payment_d7: 'historical_positive_original_record_accounts_d7',
  mature_d30_signups: 'mature_d30_accounts',
  positive_payment_d30: 'historical_positive_original_record_accounts_d30',
})

const CHANNELS = [...ACQUISITION_CHANNELS, 'unattributed']
const LABELS = ['current_28d', 'previous_28d', 'current_90d']
const DAY_MS = 86400000

export class OpportunityReportError extends Error {}

export function requireEvidence(condition, message) {
  if (!condition) throw new OpportunityReportError(message)
}

export function unavailable(reason) {
  return { value: null, status: 'unavailable', reason }
}

export function evidenceTimestamp(value) {
  requireEvidence(typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    && Number.isFinite(Date.parse(value)), 'A valid explicit timestamp with timezone is required.')
  const day = value.slice(0, 10)
  requireEvidence(new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day,
    'Invalid calendar date.')
  return new Date(value).toISOString()
}

function count(value) {
  requireEvidence(Number.isSafeInteger(value) && value >= 0, 'Counts must be nonnegative safe integers; missing is not zero.')
  return value
}

function add(a, b) {
  return count(a + b)
}

function emptyCounts() {
  return Object.fromEntries(Object.keys(COHORT_METRICS).map((key) => [key, 0]))
}

function sumCounts(rows) {
  const result = emptyCounts()
  for (const row of rows) {
    for (const key of Object.keys(COHORT_METRICS)) result[key] = add(result[key], row[key])
  }
  return result
}

function validateCounts(row) {
  for (const key of Object.keys(COHORT_METRICS)) count(row[key])
  for (const key of Object.keys(COHORT_METRICS)) {
    requireEvidence(row[key] <= row.signups, 'A cohort metric exceeds its signup denominator.')
  }
  requireEvidence(row.mature_d30_signups <= row.mature_d7_signups, 'Cohort maturity is inconsistent.')
  for (const key of ['built_form_d7', 'signed_response_proxy_d7', 'positive_payment_d7']) {
    requireEvidence(row[key] <= row.mature_d7_signups, 'A D7 outcome exceeds its mature denominator.')
  }
  requireEvidence(row.positive_payment_d30 <= row.mature_d30_signups, 'A D30 outcome exceeds its mature denominator.')
  for (const [horizon, asOf] of [
    ['built_form_d7', 'built_form_as_of'], ['signed_response_proxy_d7', 'signed_response_proxy_as_of'],
    ['positive_payment_d7', 'positive_payment_as_of'], ['positive_payment_d30', 'positive_payment_as_of'],
  ]) {
    requireEvidence(row[horizon] <= row[asOf], 'A fixed-horizon outcome exceeds its as-of observation.')
  }
}

function validateScope(scope, cohorts) {
  requireEvidence(scope?.contract_version === COHORT_SOURCE_VERSION, 'Unsupported cohort source contract; do not upgrade historical semantics.')
  requireEvidence(LABELS.includes(scope.label), 'Select exactly one supported cohort; overlapping cohorts cannot be combined.')
  requireEvidence(scope.exclusion_policy === 'legacy-staff-blocked-test-domains-v1'
    && scope.acquisition_model === 'stored_first_touch'
    && scope.normalizer_version === null && scope.landing_row_limit === 200,
  'Legacy source exclusion, acquisition/version and extraction-limit declarations are required.')
  const from = evidenceTimestamp(scope.signup_from)
  const to = evidenceTimestamp(scope.signup_to_exclusive)
  const observedAt = evidenceTimestamp(scope.observed_at)
  requireEvidence(from < to && to <= observedAt, 'Require signup_from < signup_to_exclusive <= observed_at.')
  const duration = Date.parse(to) - Date.parse(from)
  const expectedDays = scope.label === 'current_90d' ? 90 : 28
  requireEvidence(Math.abs(duration - expectedDays * DAY_MS) <= 3600000, 'Cohort label and declared window length conflict.')
  requireEvidence(evidenceTimestamp(cohorts?.generated_at) === observedAt, 'Cohort observation differs from its source export.')
  requireEvidence(cohorts.read_only === 'on', 'A read-only aggregate source export is required.')
  return {
    contract_version: COHORT_SOURCE_VERSION, label: scope.label,
    signup_from: from, signup_to_exclusive: to, observed_at: observedAt,
    date_semantics: 'half_open_signup_timestamps_outcomes_as_of_observation',
    exclusion_policy: scope.exclusion_policy, acquisition_model: scope.acquisition_model,
    normalizer_version: unavailable('not_recorded_in_legacy_aggregate'),
    acquisition_country: 'all_or_unknown', acquisition_engines: 'all_stored_channels',
    bounds_provenance: 'operator_declared_not_reconstructed_from_rows',
    landing_row_limit: 200,
  }
}

/** Only inventory-backed path text is returned; never return an input URL. */
export function publicLanding(value, publicPaths) {
  if (typeof value !== 'string' || value.includes('\\')
    || [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null
  if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|[?#]|$)/i.test(value)) return null
  if (!value.startsWith('/') && !/^https?:\/\//i.test(value)) return null
  if (value.startsWith('//')) return null
  let url
  try {
    url = new URL(value, 'https://formy.co.il')
  } catch {
    return null
  }
  if (!['formy.co.il', 'www.formy.co.il'].includes(url.hostname) || url.username || url.password || url.port) return null
  if (url.pathname.startsWith('//')) return null
  const raw = normalizePath(url.pathname).replace(/(.)\/+$/, '$1')
  if (!publicPaths.has(raw) && !Object.hasOwn(LEGACY_MARKETING_REDIRECTS, raw)) return null
  const canonical = LEGACY_MARKETING_REDIRECTS[raw] || raw
  if (!publicPaths.has(canonical)) return null
  return { raw_path: raw, canonical_path: canonical }
}

function channelName(raw) {
  return CHANNELS.includes(raw) ? raw : 'other_or_unknown'
}

function selectedRows(rows, label, withLanding) {
  requireEvidence(Array.isArray(rows), 'Both landing and independent channel aggregate datasets are required.')
  const selected = []
  const seen = new Set()
  for (const row of rows) {
    requireEvidence(row && typeof row === 'object' && LABELS.includes(row.label), 'Invalid cohort row or label.')
    if (row.label !== label) continue
    requireEvidence(typeof row.channel === 'string' && row.channel.length > 0, 'A source channel is required.')
    if (withLanding) requireEvidence(typeof row.landing === 'string', 'A source landing bucket is required.')
    const key = JSON.stringify([row.channel, ...(withLanding ? [row.landing] : [])])
    requireEvidence(!seen.has(key), 'Duplicate cohort groups cannot be summed.')
    seen.add(key)
    validateCounts(row)
    selected.push(row)
  }
  requireEvidence(selected.length > 0 || withLanding, 'The selected cohort is absent from independent channel totals.')
  return selected
}

function horizonMetric(value, denominator) {
  return denominator === 0
    ? { ...unavailable('no_mature_accounts'), denominator: 0, source_count: value }
    : { value, denominator, rate: value / denominator, status: 'observed_source_proxy' }
}

function cohortSummary(rows) {
  if (!rows.length) return unavailable('no_returned_landing_cohort_row_not_zero_signups')
  const total = sumCounts(rows)
  return {
    status: 'observed_source_aggregates',
    counts: Object.fromEntries(Object.entries(COHORT_METRICS).map(([key, name]) => [name, total[key]])),
    d7: {
      mature_accounts: total.mature_d7_signups,
      immature_accounts_excluded: total.signups - total.mature_d7_signups,
      built_accounts: horizonMetric(total.built_form_d7, total.mature_d7_signups),
      signed_response_proxy_accounts: horizonMetric(total.signed_response_proxy_d7, total.mature_d7_signups),
      historical_positive_original_record_accounts: horizonMetric(total.positive_payment_d7, total.mature_d7_signups),
      published_accounts: unavailable('not_collected_by_source'),
      counterparty_completed_accounts: unavailable('recipient_success_not_established'),
    },
    d30: {
      mature_accounts: total.mature_d30_signups,
      immature_accounts_excluded: total.signups - total.mature_d30_signups,
      historical_positive_original_record_accounts: horizonMetric(total.positive_payment_d30, total.mature_d30_signups),
      retained_paying_accounts: unavailable('captures_and_adjustments_not_reconciled'),
    },
  }
}

function searchSummary(rows) {
  if (!rows?.length) return unavailable('no_returned_row_not_zero_traffic')
  let clicks = 0
  let impressions = 0
  for (const row of rows) {
    clicks = add(clicks, count(row.clicks))
    impressions = add(impressions, count(row.impressions))
  }
  return { status: 'returned_rows_only', rows: rows.length, clicks, impressions, ctr: impressions ? clicks / impressions : null }
}

function queryBand(query) {
  // Match whole Unicode letter/mark/number/connector tokens. Hebrew permits only
  // optional vav + optional bet/lamed/mem; no arbitrary prefixes or mark stripping.
  return /(?:^|[^\p{L}\p{M}\p{N}\p{Pc}])(?:formy|\u05d5?[\u05d1\u05dc\u05de]?\u05e4\u05d5\u05e8\u05de\u05d9)(?=$|[^\p{L}\p{M}\p{N}\p{Pc}])/iu.test(query)
    ? 'brand_mention' : 'no_brand_mention'
}

function decisionBand({ reconciled, cohort, pages, pairs }) {
  if (!reconciled) {
    return { band: 'insufficient_coverage', recommendation: unavailable('landing_counts_do_not_reconcile'),
      supporting_facts: ['Independent channel totals contain observations absent from the returned landings.'] }
  }
  if (cohort.counts?.published_accounts_as_of > 0) {
    return { band: 'investigate_observed_activation',
      recommendation: 'Review the published workflow and buyer fit before changing this page.',
      supporting_facts: ['This landing group has published signup accounts in the selected source cohort.'] }
  }
  if (cohort.counts?.signup_accounts > 0) {
    return { band: 'investigate_observed_signup_demand',
      recommendation: 'Investigate the signup-to-publication handoff; do not assume payment intent.',
      supporting_facts: ['Signup observations exist; no published account is recorded for this returned group as of observation.'] }
  }
  if ((pages.impressions ?? 0) > 0 || (pairs.impressions ?? 0) > 0) {
    return { band: 'search_only_observation',
      recommendation: 'Review aggregate search intent; account demand is not established by these search rows.',
      supporting_facts: ['Returned search rows show visibility, not customer identity or business activation.'] }
  }
  return { band: 'insufficient_coverage', recommendation: unavailable('no_supported_page_observation'),
    supporting_facts: ['Missing source rows are not evidence of zero demand.'] }
}

export function buildRevenueOpportunityReport({ scope, cohorts, gsc, publicPaths }) {
  requireEvidence(publicPaths instanceof Set, 'An exact public-path inventory is required.')
  const cohortScope = validateScope(scope, cohorts)
  const landings = selectedRows(cohorts.reports?.cohort_by_landing, scope.label, true)
  const channels = selectedRows(cohorts.reports?.cohort_by_channel, scope.label, false)
  requireEvidence(cohorts.reports.cohort_by_landing.length <= scope.landing_row_limit, 'Landing rows exceed the declared source cap.')
  const sourceChannels = new Map(channels.map((row) => [row.channel, row]))
  const residualRows = []
  let reconciled = true
  for (const row of landings) requireEvidence(sourceChannels.has(row.channel), 'A landing channel is absent from independent totals.')
  for (const row of channels) {
    const returned = sumCounts(landings.filter((landing) => landing.channel === row.channel))
    const residual = emptyCounts()
    for (const key of Object.keys(COHORT_METRICS)) {
      residual[key] = row[key] - returned[key]
      requireEvidence(residual[key] >= 0, 'Returned landing counts exceed independent channel totals.')
      if (residual[key] !== 0) reconciled = false
    }
    residualRows.push({ channel: channelName(row.channel), source: row, returned, residual })
  }
  const reconciliation = [...new Set(residualRows.map((row) => row.channel))].sort().map((channel) => {
    const rows = residualRows.filter((row) => row.channel === channel)
    const source = sumCounts(rows.map((row) => row.source))
    const returned = sumCounts(rows.map((row) => row.returned))
    const residual = sumCounts(rows.map((row) => row.residual))
    return {
      channel,
      metrics: Object.fromEntries(Object.entries(COHORT_METRICS).map(([key, name]) => [name, {
        source_total: source[key],
        returned_landing_total: returned[key],
        unallocated_residual: residual[key],
      }])),
    }
  })
  for (const row of [...landings, ...channels]) {
    for (const days of [7, 30]) {
      if (Date.parse(cohortScope.observed_at) - Date.parse(cohortScope.signup_from) < days * DAY_MS) {
        requireEvidence(row[`mature_d${days}_signups`] === 0, 'A cohort has mature accounts before its first possible maturity date.')
      }
    }
  }

  const groups = new Map()
  const groupFor = (landing) => {
    if (!groups.has(landing.canonical_path)) groups.set(landing.canonical_path, {
      canonical_path: landing.canonical_path, aliases: new Set(), cohorts: [], pages: [], pairs: [],
    })
    const group = groups.get(landing.canonical_path)
    group.aliases.add(landing.raw_path)
    return group
  }
  const withheld = []
  for (const row of landings) {
    const landing = publicLanding(row.landing, publicPaths)
    if (landing) groupFor(landing).cohorts.push({ ...row, safe_raw_path: landing.raw_path })
    else withheld.push(row)
  }
  let withheldPages = 0
  let withheldPairs = 0
  for (const [kind, rows] of [['pages', gsc?.pages], ['pairs', gsc?.queryPages]]) {
    requireEvidence(rows === undefined || rows === null || Array.isArray(rows), 'Invalid search dataset.')
    for (const row of rows ?? []) {
      requireEvidence(Array.isArray(row.keys) && row.keys.length === (kind === 'pages' ? 1 : 2)
        && row.keys.every((key) => typeof key === 'string'), 'Actual page/query-page dimensions are required.')
      count(row.clicks)
      count(row.impressions)
      const landing = publicLanding(row.keys[kind === 'pages' ? 0 : 1], publicPaths)
      if (landing) groupFor(landing)[kind].push(row)
      else if (kind === 'pages') withheldPages++
      else withheldPairs++
    }
  }
  const pageGroups = [...groups.values()].sort((a, b) => a.canonical_path.localeCompare(b.canonical_path, 'en'))
    .map((group) => {
      const cohort = cohortSummary(group.cohorts)
      const pages = searchSummary(group.pages)
      const pairs = searchSummary(group.pairs)
      return {
        canonical_path: group.canonical_path,
        public_raw_paths: [...group.aliases].sort(),
        cohort,
        acquisition_channels: [...new Set(group.cohorts.map((row) => channelName(row.channel)))].sort().map((channel) => ({
          channel, ...cohortSummary(group.cohorts.filter((row) => channelName(row.channel) === channel)),
        })),
        raw_landing_cohorts: [...new Set(group.cohorts.map((row) => row.safe_raw_path))].sort().map((raw) => ({
          raw_path: raw, ...cohortSummary(group.cohorts.filter((row) => row.safe_raw_path === raw)),
        })),
        search: {
          returned_pages: pages, returned_query_page_pairs: pairs,
          query_bands: Object.fromEntries(['brand_mention', 'no_brand_mention'].map((band) => [
            band, searchSummary(group.pairs.filter((row) => queryBand(row.keys[0]) === band)),
          ])),
        },
        decision: {
          ...decisionBand({ reconciled, cohort, pages, pairs }),
          observed_support: {
            signup_accounts: cohort.counts?.signup_accounts ?? null,
            verified_accounts_as_of: cohort.counts?.verified_accounts_as_of ?? null,
            published_accounts_as_of: cohort.counts?.published_accounts_as_of ?? null,
            returned_page_impressions: pages.impressions ?? null,
            returned_pair_impressions: pairs.impressions ?? null,
          },
          coverage: {
            landing_reconciliation: reconciled ? 'matched_source_aggregates' : 'incomplete',
            sample_inference: 'descriptive_only_no_significance_test',
            channel_basis: 'all_selected_signup_channels_kept_separate_below',
          },
        },
      }
    })

  return {
    contract_version: OPPORTUNITY_REPORT_VERSION,
    query_band_model: {
      version: 'formy-brand-tokens-v2',
      boundaries: 'Unicode_letters_marks_numbers_and_connector_punctuation_are_token_characters',
      hebrew_prefixes: 'optional_vav_then_optional_bet_lamed_or_mem_only',
      latin_matching: 'case_insensitive_whole_token_no_attached_prefixes',
      limitations: 'No_stemming_mark_stripping_or_other_prefix_inference;_brand_mentions_are_not_navigational_intent.',
    },
    cohort_scope: cohortScope,
    reconciliation: {
      status: reconciled ? 'matched_independent_source_aggregates' : 'incomplete_returned_landings',
      source_landing_rows_all_cohorts: cohorts.reports.cohort_by_landing.length,
      landing_limit_reached: cohorts.reports.cohort_by_landing.length >= scope.landing_row_limit,
      selected_returned_landing_rows: landings.length,
      by_channel: reconciliation,
      independent_cohort_totals: cohortSummary(channels),
      returned_landing_totals: cohortSummary(landings),
      withheld_private_or_unknown_landing_totals: cohortSummary(withheld),
      external_population_reconciliation: unavailable('only_same_export_channel_and_landing_aggregates_reconciled'),
    },
    search_coverage: {
      withheld_page_rows: withheldPages, withheld_query_page_rows: withheldPairs,
      returned_page_totals: searchSummary(gsc?.pages),
      returned_query_page_totals: searchSummary(gsc?.queryPages),
      completeness: 'not_established',
    },
    pages: pageGroups,
    financial_outcomes: {
      current_financial_contract_reconciliation: unavailable('legacy_predicate_not_equivalent_to_local_financial_evidence_v1'),
      captured_payment_accounts: unavailable('legacy_original_records_not_captures'),
      settled_customer_accounts: unavailable('seller_settlement_not_recorded'),
      net_retained_revenue: unavailable('captures_and_adjustments_not_reconciled'),
      retained_paying_rate: unavailable('captures_and_adjustments_not_reconciled'),
    },
    prohibited_inferences: {
      click_to_signup_rate: unavailable('incompatible_search_and_signup_populations'),
      customer_query_attribution: unavailable('query_page_aggregates_do_not_identify_customers'),
      assisted_signup_linkage: unavailable('no_exact_flow_anonymous_history_never_assigned'),
      significance_or_uplift: unavailable('descriptive_observational_cohorts_not_an_experiment'),
    },
    limitations: [
      'Only one signup cohort is selected; overlapping current/previous/90-day source cohorts are never summed.',
      'As-of outcomes include follow-up after the signup window. D7/D30 are source cumulative signup-relative proxies, not calendar retention.',
      'Original positive completed-record observations may include fully credited invoices; no captured cash, bank settlement, net revenue or catalog MRR is inferred.',
      'The legacy financial predicate and exclusions are not retroactively upgraded to the current local financial contract.',
      'Publication and signed responses may include owner tests; counterparty completion and D7 publication are not measured by this source.',
      'Raw paths mean allowlisted public paths without queries/fragments; unknown and private URLs are withheld, not treated as nonexistent.',
      'Query bands describe returned actual query/page rows only; no query text, identities, browser IDs, form slugs or answers are emitted.',
      'Search scope, first-touch cohort country/engines and observation time remain separate even when calendar dates align.',
      'All counts are descriptive, including tiny samples. Decision bands are investigation prompts, not ranked opportunities or causal conclusions.',
      'Unknown internal users, deletion, missing first touch and collection loss remain source gaps; matching aggregate totals does not establish a complete census.',
    ],
  }
}
