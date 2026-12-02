import { describe, it, expect } from 'vitest'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Lock-down for the new admin backoffice translation surface. The
 * backoffice ships Hebrew-first; English is the parity locale used by
 * the OpnForm test suite. Both must include the same keys so language
 * switches don't expose raw i18n tokens to operators.
 */
const requiredKeys: string[] = [
  'admin.backoffice.title',
  'admin.backoffice.subtitle',
  'admin.backoffice.role_admin',
  'admin.backoffice.role_moderator',
  'admin.backoffice.nav_label',
  'admin.backoffice.nav.overview',
  'admin.backoffice.nav.analytics',
  'admin.backoffice.nav.users',
  'admin.backoffice.nav.subscriptions',
  'admin.backoffice.nav.workspaces',
  'admin.backoffice.nav.forms',
  'admin.backoffice.nav.audit',
  'admin.backoffice.nav.lookup',
  'admin.backoffice.channels.organic',
  'admin.backoffice.channels.paid',
  'admin.backoffice.channels.direct',
  'admin.backoffice.list.empty',
  'admin.backoffice.list.empty_filtered',
  'admin.backoffice.list.error_title',
  'admin.backoffice.list.error_description',
  'admin.backoffice.list.retry',
  'admin.backoffice.list.refresh',
  'admin.backoffice.list.per_page',
  'admin.backoffice.list.filters_label',
  'admin.backoffice.list.clear_filters',
  'admin.backoffice.list.sort_label',
  'admin.backoffice.list.showing',
  'admin.backoffice.page_error.title',
  'admin.backoffice.page_error.description',
  'admin.backoffice.page_error.retry',
  'admin.backoffice.page_error.reload',
  'admin.backoffice.lookup.back',
  'admin.backoffice.lookup.description',
  'admin.backoffice.users.description',
  'admin.backoffice.subscriptions.description',
  'admin.backoffice.workspaces.description',
  'admin.backoffice.forms.description',
  'admin.backoffice.audit.description',
  'admin.backoffice.overview.users_total',
  'admin.backoffice.overview.users_new_30d',
  'admin.backoffice.overview.signups_trend',
  'admin.backoffice.overview.acquisition_mix',
  'admin.backoffice.overview.subscriptions_by_status',
  'admin.backoffice.analytics.title',
  'admin.backoffice.analytics.range_24h',
  'admin.backoffice.analytics.range_3d',
  'admin.backoffice.analytics.range_7d',
  'admin.backoffice.analytics.range_14d',
  'admin.backoffice.analytics.range_1y',
  'admin.backoffice.analytics.range_all',
  'admin.backoffice.analytics.retry',
  'admin.backoffice.analytics.comparison_new',
  'admin.backoffice.analytics.partial_title',
  'admin.backoffice.analytics.empty_title',
  'admin.backoffice.analytics.signups_title',
  'admin.backoffice.analytics.acquisition_channel_title',
  'admin.backoffice.analytics.top_landing_title',
  'admin.backoffice.analytics.funnel_signed_up',
  'admin.backoffice.analytics.funnel_subscription_status',
  'admin.backoffice.analytics.subscription_status_rate',
  'admin.backoffice.analytics.subscription_status_note',
  'admin.backoffice.analytics.captured_payment_accounts',
  'admin.backoffice.analytics.settled_customer_accounts',
  'admin.backoffice.analytics.net_retained_revenue',
  'admin.backoffice.analytics.net_mrr',
  'admin.backoffice.analytics.financial_coverage_note',
  'admin.backoffice.analytics.run_rate_note',
  'admin.backoffice.analytics.contracted_mrr',
  'admin.backoffice.analytics.contracted_mrr_hint',
  'admin.backoffice.analytics.contracted_mrr_seats',
  'admin.backoffice.analytics.contracted_mrr_unpriced',
  'admin.backoffice.analytics.contracted_arr',
  'admin.backoffice.analytics.contracted_arr_hint',
  'admin.backoffice.analytics.contracted_arpa',
  'admin.backoffice.analytics.paying_accounts',
  'admin.backoffice.analytics.financial_scope',
  'admin.backoffice.analytics.historical_positive_records',
  'admin.backoffice.analytics.positive_records_note',
  'admin.backoffice.analytics.active_paddle_accounts',
  'admin.backoffice.analytics.active_license_accounts',
  'admin.backoffice.analytics.configured_access_grant_accounts',
  'admin.backoffice.analytics.subscription_breakdown_title',
  'admin.backoffice.analytics.subscription_groups_note',
  'admin.backoffice.analytics.subscription_chart_aria',
  'admin.backoffice.analytics.subscription_source_paddle',
  'admin.backoffice.analytics.subscription_source_manual_grant',
  'admin.backoffice.analytics.subscription_source_app_trial',
  'admin.backoffice.analytics.subscription_source_unknown',
  'admin.backoffice.analytics.subscription_status_active',
  'admin.backoffice.analytics.subscription_status_trialing',
  'admin.backoffice.analytics.subscription_status_past_due',
  'admin.backoffice.analytics.subscription_status_paused',
  'admin.backoffice.analytics.subscription_status_canceled',
  'admin.backoffice.analytics.subscription_status_unknown',
  'admin.backoffice.analytics.verified_within_10m',
  'admin.backoffice.analytics.verified_within_1h',
  'admin.backoffice.analytics.verified_within_24h',
  'admin.backoffice.analytics.resend_conversion',
  'admin.backoffice.analytics.verification_delivery_summary',
  'admin.backoffice.analytics.retention_seen_7d',
  'admin.backoffice.users.search_placeholder',
  'admin.backoffice.users.col_email',
  'admin.backoffice.users.col_channel',
  'admin.backoffice.users.col_last_seen',
  'admin.backoffice.users.online',
  'admin.backoffice.users.offline',
  'admin.backoffice.users.detail_title',
  'admin.backoffice.users.detail_acquisition',
  'admin.backoffice.users.verify_email_action',
  'admin.backoffice.users.verify_email_title',
  'admin.backoffice.users.verify_email_confirm',
  'admin.backoffice.users.verify_email_confirm_action',
  'admin.backoffice.users.verify_email_success',
  'admin.backoffice.users.verify_email_error',
  'admin.backoffice.users.col_emails',
  'admin.backoffice.users.emails_none',
  'admin.backoffice.users.emails_summary_hint',
  'admin.backoffice.users.detail_email',
  'admin.backoffice.users.detail_email_activity',
  'admin.backoffice.users.email_open_log',
  'admin.backoffice.users.email_sent_total',
  'admin.backoffice.users.email_opened_total',
  'admin.backoffice.users.email_last_sent',
  'admin.backoffice.users.email_last_opened',
  'admin.backoffice.users.email_opens_caveat',
  'admin.backoffice.users.email_empty',
  'admin.backoffice.users.email_no_subject',
  'admin.backoffice.users.email_truncated',
  'admin.backoffice.subscriptions.col_paddle_id',
  'admin.backoffice.workspaces.col_owners',
  'admin.backoffice.forms.state_trashed',
  'admin.backoffice.audit.col_action',
  'admin.verification_email.resend',
  'admin.verification_email.confirm',
  'admin.verification_email.success',
  'admin.verification_email.error',
  'dashboard.user.backoffice',
]

function getByPath(tree: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, segment) => {
    if (acc && typeof acc === 'object' && segment in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[segment]
    }
    return undefined
  }, tree)
}

describe('admin backoffice i18n', () => {
  it.each([
    ['he', he, 'דיוור', 'אימייל'],
    ['en', en, 'Email', 'Email'],
  ])('preserves email activity and account address labels in %s', (_locale, messages, activity, address) => {
    expect(getByPath(messages, 'admin.backoffice.users.detail_email_activity')).toBe(activity)
    expect(getByPath(messages, 'admin.backoffice.users.detail_email')).toBe(address)
  })

  it.each(requiredKeys)('exposes %s in he.json', (key) => {
    const value = getByPath(he, key)
    expect(value, `missing he key ${key}`).toBeTypeOf('string')
    expect((value as string).length).toBeGreaterThan(0)
  })

  it.each(requiredKeys)('exposes %s in en.json', (key) => {
    const value = getByPath(en, key)
    expect(value, `missing en key ${key}`).toBeTypeOf('string')
    expect((value as string).length).toBeGreaterThan(0)
  })
})
