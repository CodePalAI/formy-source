import { describe, it, expect } from 'vitest'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Phase 2 — dashboard.* i18n scaffold contract tests.
 *
 * The `dashboard.*` namespace is the translation surface shared by the
 * Hebrew OpnForm-parity dashboard (Phase 3+) and its trash / settings /
 * sidebar subroutes (Phase 5). This suite pins the namespace shape and
 * guards against drift between the Hebrew-authoritative `he.json` and
 * the English mirror in `en.json`.
 *
 * All assertions are pure JSON-shape checks — no Nuxt / vue-i18n runtime
 * required. For end-to-end rendering wiring, see
 * `test/nuxt/dashboard-i18n.smoke.spec.ts`.
 */

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

function flattenKeys(obj: Json, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return [prefix]
  }
  return Object.keys(obj)
    .sort()
    .flatMap((k) => flattenKeys((obj as Record<string, Json>)[k], prefix ? `${prefix}.${k}` : k))
}

function flattenLeaves(obj: Json, prefix = ''): Array<[string, string]> {
  if (typeof obj === 'string') {
    return [[prefix, obj]]
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return []
  }
  return Object.keys(obj).flatMap((k) =>
    flattenLeaves((obj as Record<string, Json>)[k], prefix ? `${prefix}.${k}` : k),
  )
}

/**
 * Extract ICU placeholder identifiers from a message string.
 * Matches `{name}`, `{count, plural, ...}`, `{date, date, short}`, etc.
 * Ignores nested placeholders inside plural branches — callers only need
 * the top-level binding names for parity checks.
 */
function extractPlaceholders(msg: string): string[] {
  const names = new Set<string>()
  // Top-level `{identifier` tokens. We deliberately skip nested `{` inside
  // plural branches (e.g. `# views`) because `#` is not a placeholder name.
  const re = /\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(msg)) !== null) {
    names.add(m[1])
  }
  return [...names].sort()
}

/**
 * Balance braces across an ICU message to catch accidental truncation.
 * Ignores escaped braces (vue-i18n/ICU convention: `''` and `{'{'}`) and
 * treats `#` as literal text. Returns true when every `{` has a matching `}`.
 */
function hasBalancedBraces(msg: string): boolean {
  let depth = 0
  for (const ch of msg) {
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth < 0) return false
    }
  }
  return depth === 0
}

// Authoritative key contract. Any intentional change here must be mirrored
// in both he.json and en.json in the same PR.
const EXPECTED_KEYS: readonly string[] = [
  'dashboard.forms.refresh',
  'dashboard.forms.clear_search',
  'dashboard.forms.error_title',
  'dashboard.forms.error_body',
  'dashboard.forms.retry',
  'dashboard.forms.results_count',
  'dashboard.forms.updating',
  'dashboard.forms.filtered',
  'dashboard.forms.no_results_hint',
  'dashboard.forms.load_more_error',
  'dashboard.forms.no_workspace_title',
  'dashboard.forms.no_workspace_body',
  'dashboard.kpis.overview',
  'dashboard.kpis.published',
  'dashboard.kpis.all_time',
  'dashboard.kpis.response_activity',
  'dashboard.kpis.last_seven_days',
  'dashboard.kpis.trend_unavailable',
  'dashboard.kpis.no_recent_responses',
  'dashboard.kpis.responses_recent',
  'dashboard.kpis.responses_total',
  'dashboard.favorites.error',
  'dashboard.activity.error',
  'dashboard.bulk.select_visible',
  'dashboard.bulk.limit',
  'dashboard.form_card.copied_short',
  'dashboard.form_card.share_short',
  'dashboard.form_card.copy_error',
  'dashboard.form_card.publish_hint',
  'dashboard.form_card.publish_label',
  'dashboard.form_card.publish_short',
  'dashboard.form_card.published',
  'dashboard.form_card.open_responses',
  'dashboard.form_card.name_label',
  'dashboard.form_card.conversion_short',
  'dashboard.form_card.copied_toast',
  'dashboard.form_card.delete_modal.body',
  'dashboard.form_card.delete_modal.cancel',
  'dashboard.form_card.delete_modal.confirm',
  'dashboard.form_card.delete_modal.title',
  'dashboard.form_card.draft_warning',
  'dashboard.form_card.menu.create_template',
  'dashboard.form_card.menu.duplicate',
  'dashboard.form_card.menu.edit',
  'dashboard.form_card.menu.rename',
  'dashboard.form_card.menu.settings',
  'dashboard.form_card.menu.share',
  'dashboard.form_card.menu.switch_workspace',
  'dashboard.form_card.menu.trash',
  'dashboard.form_card.menu.view_live',
  'dashboard.form_card.menu_aria',
  'dashboard.form_card.submissions',
  'dashboard.form_card.submissions_title',
  'dashboard.form_card.submissions_zero',
  'dashboard.form_card.updated_at',
  'dashboard.form_card.updated_title',
  'dashboard.form_card.views',
  'dashboard.form_card.views_title',
  'dashboard.form_card.views_zero',
  'dashboard.form_row.actions.edit',
  'dashboard.form_row.actions.publish',
  'dashboard.form_row.actions.rename',
  'dashboard.form_row.actions.unpublish',
  'dashboard.form_row.actions.view_live_unavailable',
  'dashboard.form_row.presentation.multi_step',
  'dashboard.form_row.presentation.single_step',
  'dashboard.form_row.submissions.many',
  'dashboard.form_row.submissions.one',
  'dashboard.form_row.submissions.zero',
  'dashboard.form_row.toasts.share_link_missing',
  'dashboard.forms.create_cta',
  'dashboard.forms.empty_state_body',
  'dashboard.forms.empty_state_cta',
  'dashboard.forms.empty_state_title',
  'dashboard.forms.load_error',
  'dashboard.forms.load_more',
  'dashboard.forms.quick_start.ai_body',
  'dashboard.forms.quick_start.ai_title',
  'dashboard.forms.quick_start.blank_body',
  'dashboard.forms.quick_start.blank_title',
  'dashboard.forms.quick_start.template_body',
  'dashboard.forms.quick_start.template_title',
  'dashboard.forms.search_placeholder',
  'dashboard.forms.sort.created',
  'dashboard.forms.sort.label',
  'dashboard.forms.sort.recent',
  'dashboard.forms.sort.submissions',
  'dashboard.forms.stats.forms',
  'dashboard.forms.stats.submissions',
  'dashboard.forms.stats.views',
  'dashboard.forms.subtitle',
  'dashboard.forms.summary',
  'dashboard.forms.tabs.all',
  'dashboard.forms.tabs.draft',
  'dashboard.forms.tabs.published',
  'dashboard.forms.title',
  'dashboard.sidebar.api_docs',
  'dashboard.sidebar.contact_support',
  'dashboard.sidebar.create_form',
  'dashboard.sidebar.feature_requests',
  'dashboard.sidebar.help_center',
  'dashboard.sidebar.home',
  'dashboard.sidebar.kbd_hint',
  'dashboard.sidebar.mobile_upgrade',
  'dashboard.sidebar.open_source',
  'dashboard.sidebar.sections.help',
  'dashboard.sidebar.sections.product',
  'dashboard.sidebar.templates',
  'dashboard.sidebar.toggle_menu_aria',
  'dashboard.sidebar.upgrade_modal_title',
  'dashboard.sidebar.upgrade_to_pro',
  'dashboard.sidebar.whats_new',
  'dashboard.toasts.deleted',
  'dashboard.toasts.duplicate_integrations_deactivated',
  'dashboard.toasts.duplicate_integrations_skipped',
  'dashboard.toasts.duplicated',
  'dashboard.toasts.error',
  'dashboard.toasts.error_delete',
  'dashboard.toasts.error_duplicate',
  'dashboard.toasts.error_generic',
  'dashboard.toasts.error_publish_toggle',
  'dashboard.toasts.error_rename',
  'dashboard.toasts.force_deleted',
  'dashboard.toasts.force_deleted_error',
  'dashboard.toasts.published',
  'dashboard.toasts.renamed',
  'dashboard.toasts.restored',
  'dashboard.toasts.unpublished',
  'dashboard.trash.cancel',
  'dashboard.trash.confirm_body',
  'dashboard.trash.confirm_title',
  'dashboard.trash.delete_forever',
  'dashboard.trash.deleted_at_title',
  'dashboard.trash.empty_state_body',
  'dashboard.trash.empty_state_title',
  'dashboard.trash.load_error',
  'dashboard.trash.restore',
  'dashboard.trash.subtitle',
  'dashboard.trash.title',
  'dashboard.upgrade_banner.close',
  'dashboard.upgrade_nudge.contact_description',
  'dashboard.upgrade_nudge.cta',
  'dashboard.upgrade_nudge.cta_contact',
  'dashboard.upgrade_nudge.price_custom',
  'dashboard.upgrade_nudge.price_hint',
  'dashboard.upgrade_nudge.title.basic',
  'dashboard.upgrade_nudge.title.enterprise',
  'dashboard.upgrade_nudge.title.lite',
  'dashboard.upgrade_nudge.title.pro',
  'dashboard.user.account',
  'dashboard.user.admin',
  'dashboard.user.backoffice',
  'dashboard.user.billing',
  'dashboard.user.greeting',
  'dashboard.user.impersonating',
  'dashboard.user.logout',
  'dashboard.workspace.billing',
  'dashboard.workspace.create',
  'dashboard.workspace.current_label',
  'dashboard.workspace.custom_domains',
  'dashboard.workspace.delete',
  'dashboard.workspace.basic_plan',
  'dashboard.workspace.enterprise_plan',
  'dashboard.workspace.free_plan',
  'dashboard.workspace.lite_plan',
  'dashboard.workspace.invite_members',
  'dashboard.workspace.member_count',
  'dashboard.workspace.members',
  'dashboard.workspace.plan_badge.basic',
  'dashboard.workspace.plan_badge.enterprise',
  'dashboard.workspace.plan_badge.free',
  'dashboard.workspace.plan_badge.lite',
  'dashboard.workspace.plan_badge.pro',
  'dashboard.workspace.pro_badge',
  'dashboard.workspace.pro_plan',
  'dashboard.workspace.settings',
  'dashboard.workspace.switch',
  'dashboard.workspace.load_error_title',
  'dashboard.workspace.load_error_body',
  'dashboard.workspace.upgrade_create_description',
  'dashboard.workspace.upgrade_create_title',
  'dashboard.workspace.upgrade_invite_title',
  // --- Dashboard redesign additions ---
  'dashboard.forms.search_filter',
  'dashboard.forms.remove_filter',
  'dashboard.forms.load_error_title',
  'dashboard.forms.load_error_body',
  'dashboard.forms.refresh_error',
  'dashboard.forms.readonly_empty',
  'dashboard.forms.no_results_title',
  'dashboard.forms.no_forms_yet_title',
  'dashboard.forms.no_forms_yet_hint',
  'dashboard.template_suggestions.title',
  'dashboard.template_suggestions.title_closest',
  'dashboard.template_suggestions.body',
  'dashboard.template_suggestions.use',
  'dashboard.template_suggestions.view_all',
  'dashboard.template_suggestions.loading',
  'dashboard.template_suggestions.error_title',
  'dashboard.template_suggestions.error_body',
  'dashboard.template_suggestions.retry',
  'dashboard.template_suggestions.search_gallery',
  'dashboard.template_suggestions.empty_title',
  'dashboard.template_suggestions.empty_body',
  'dashboard.template_suggestions.browse_all',
  'dashboard.template_suggestions.build_with_ai',
  'dashboard.template_suggestions.start_blank',
  'dashboard.bulk.selection_changed',
  'dashboard.form_card.copied_label',
  'dashboard.activity.error_body',
  'dashboard.forms.no_results',
  'dashboard.forms.clear_filters',
  'dashboard.forms.toolbar_aria',
  'dashboard.forms.status_aria',
  'dashboard.kpis.this_week',
  'dashboard.nav.aria',
  'dashboard.nav.forms',
  'dashboard.nav.insights',
  'dashboard.view.label',
  'dashboard.view.list',
  'dashboard.view.grid',
  'dashboard.favorites.add',
  'dashboard.favorites.remove',
  'dashboard.onboarding.title',
  'dashboard.past_due.cta',
  'dashboard.past_due.description',
  'dashboard.past_due.new_tab',
  'dashboard.past_due.title',
  'dashboard.onboarding.dismiss',
  'dashboard.onboarding.progress',
  'dashboard.onboarding.steps.create',
  'dashboard.onboarding.steps.create_cta',
  'dashboard.onboarding.steps.publish',
  'dashboard.onboarding.steps.publish_cta',
  'dashboard.onboarding.steps.collect',
  'dashboard.onboarding.steps.collect_cta',
  'dashboard.onboarding.steps.collect_hint',
  'dashboard.plan_usage.account_scope',

  // The admin-gifted plan banner: what the user was given and when it lapses.
  'dashboard.plan_gift.title',
  'dashboard.plan_gift.description',
  'dashboard.plan_gift.close',
  'dashboard.plan_trial.title',
  'dashboard.plan_trial.started_title',
  'dashboard.plan_trial.description',
  'dashboard.plan_trial.sidebar_description',
  'dashboard.plan_trial.description_plain',
  'dashboard.plan_trial.sidebar_description_plain',
  'dashboard.plan_trial.cta',
  'dashboard.plan_trial.badge',
  'dashboard.plan_trial.close',
  // Publishing a signature form started the trial: the share page says it is
  // starting, then what it opened.
  'dashboard.plan_trial.auto.pending_title',
  'dashboard.plan_trial.auto.pending_body',
  'dashboard.plan_trial.auto.lead',
  // The trial offer: why it is offered, what it includes and keeps out,
  // and the /plan-trial landing page every "try it free" link opens.
  'dashboard.plan_trial.offer.title',
  'dashboard.plan_trial.offer.lead_form',
  'dashboard.plan_trial.offer.lead_account',
  'dashboard.plan_trial.offer.lead_plain',
  'dashboard.plan_trial.offer.reasons.signed_submissions_limit',
  'dashboard.plan_trial.offer.reasons.signed_submissions_unlimited',
  'dashboard.plan_trial.offer.reasons.file_upload',
  'dashboard.plan_trial.offer.reasons.remove_branding',
  'dashboard.plan_trial.offer.terms',
  'dashboard.plan_trial.offer.withheld',
  'dashboard.plan_trial.offer.withheld_items.bulk_send',
  'dashboard.plan_trial.offer.withheld_items.phone_delivery',
  'dashboard.plan_trial.offer.withheld_items.team_invites',
  'dashboard.plan_trial.offer.start',
  'dashboard.plan_trial.offer.not_now',
  'dashboard.plan_trial.offer.accepted_title',
  'dashboard.plan_trial.offer.accepted_body',
  'dashboard.plan_trial.offer.gate_title',
  'dashboard.plan_trial.offer.gate_terms',
  'dashboard.plan_trial.offer.gate_accepted_wall',
  'dashboard.plan_trial.offer.gate_accepted_plan',
  'dashboard.plan_trial.offer.gate_accepted_followup',
  'dashboard.plan_trial.offer.gate_continue',
  'dashboard.plan_trial.offer.error',
  'dashboard.plan_trial.offer.sidebar_description',
  'dashboard.plan_trial.offer.sidebar_cta',
  'dashboard.plan_trial.offer.sidebar_quiet',
  'dashboard.plan_trial.offer.mobile_chip',
  'dashboard.plan_trial.offer.quota_line',
  'dashboard.plan_trial.offer.quota_line_storage',
  'dashboard.plan_trial.offer.quota_cta',
  'dashboard.plan_trial.offer.page_seo_title',
  'dashboard.plan_trial.offer.page_unavailable_title',
  'dashboard.plan_trial.offer.page_unavailable_body',
  'dashboard.plan_trial.offer.page_no_form_body',
  'dashboard.plan_trial.offer.page_active_title',
  'dashboard.plan_trial.offer.page_active_body',
  'dashboard.plan_trial.offer.page_home',
  'dashboard.plan_trial.offer.page_create_form',
  // The last days of a trial, from the account's own usage.
  'dashboard.plan_trial.ending.title',
  'dashboard.plan_trial.ending.used',
  'dashboard.plan_trial.ending.consequence',
  'dashboard.plan_trial.ending.sidebar',
  'dashboard.plan_trial.ending.consequence_plain',
  'dashboard.plan_trial.ending.sidebar_plain',
  'dashboard.plan_trial.ending.long_forms',
  'dashboard.plan_trial.ending.also',
  'dashboard.plan_trial.ending.fit',
  'dashboard.plan_trial.ending.cta',
  'dashboard.plan_trial.ending.close',
  // The one-time notice after a trial lapses.
  'dashboard.plan_trial.ended.title',
  'dashboard.plan_trial.ended.consequence',
  'dashboard.plan_trial.ended.consequence_plain',
  'dashboard.plan_trial.ended.long_forms',
  'dashboard.plan_trial.ended.also',
  'dashboard.plan_trial.ended.cta_compare',
  'dashboard.plan_trial.ended.close',

  // Guided dashboard tour (driver.js) — auto-started on first visit,
  // replayable from the user menu.
  'dashboard.tour.progress',
  'dashboard.tour.next',
  'dashboard.tour.previous',
  'dashboard.tour.done',
  'dashboard.tour.skip',
  'dashboard.tour.replay',
  'dashboard.tour.replay_hint',
  'dashboard.tour.steps.welcome.title',
  'dashboard.tour.steps.welcome.description',
  'dashboard.tour.steps.create.title',
  'dashboard.tour.steps.create.description',
  'dashboard.tour.steps.quickstart.title',
  'dashboard.tour.steps.quickstart.description',
  'dashboard.tour.steps.forms.title',
  'dashboard.tour.steps.forms.description',
  'dashboard.tour.steps.organize.title',
  'dashboard.tour.steps.organize.description',
  'dashboard.tour.steps.insights.title',
  'dashboard.tour.steps.insights.description',
  'dashboard.tour.steps.finish.title',
  'dashboard.tour.steps.finish.description',
  'dashboard.plan_usage.active_forms',
  'dashboard.plan_usage.contact_unlimited',
  'dashboard.plan_usage.description',
  // The same limits, told to a co-admin or member, who cannot upgrade.
  'dashboard.plan_usage.description_ask_owner',
  'dashboard.plan_usage.details_cta',
  'dashboard.plan_usage.near_title',
  'dashboard.plan_usage.reached_title',
  'dashboard.plan_usage.signed_submissions',
  'dashboard.plan_usage.storage',
  'dashboard.plan_usage.upgrade_cta',
  'dashboard.plan_usage.usage',
  'dashboard.activity.title',
  'dashboard.activity.empty',
  'dashboard.activity.new_response',
  'dashboard.activity.untitled',
  'dashboard.folders.all',
  'dashboard.folders.label',
  'dashboard.folders.all_forms',
  'dashboard.folders.favorites',
  'dashboard.folders.new',
  'dashboard.folders.manage',
  'dashboard.folders.rename',
  'dashboard.folders.delete',
  'dashboard.folders.delete_title',
  'dashboard.folders.delete_confirm',
  'dashboard.folders.deleted',
  'dashboard.folders.delete_error',
  'dashboard.folders.create_title',
  'dashboard.folders.edit_title',
  'dashboard.folders.name_label',
  'dashboard.folders.name_placeholder',
  'dashboard.folders.color_label',
  'dashboard.folders.colors.brand',
  'dashboard.folders.colors.accent',
  'dashboard.folders.colors.amber',
  'dashboard.folders.colors.emerald',
  'dashboard.folders.colors.rose',
  'dashboard.folders.colors.violet',
  'dashboard.folders.colors.slate',
  'dashboard.folders.cancel',
  'dashboard.folders.save',
  'dashboard.folders.created',
  'dashboard.folders.updated',
  'dashboard.folders.error',
  'dashboard.tags.label',
  'dashboard.tags.button',
  'dashboard.tags.all',
  'dashboard.move.title',
  'dashboard.move.none',
  'dashboard.move.empty',
  'dashboard.bulk.selected',
  'dashboard.bulk.select_form',
  'dashboard.bulk.publish',
  'dashboard.bulk.draft',
  'dashboard.bulk.pin',
  'dashboard.bulk.move',
  'dashboard.bulk.trash',
  'dashboard.bulk.clear',
  'dashboard.bulk.trash_title',
  'dashboard.bulk.trash_confirm',
  'dashboard.bulk.done',
  'dashboard.bulk.partial',
  'dashboard.bulk.error',
  // --- Bulk find & replace, bulk notice, and bulk print-ready PDF export ---
  'dashboard.bulk.replace',
  'dashboard.bulk.add_notice',
  'dashboard.bulk.export_pdf',
  'dashboard.replace.title',
  'dashboard.replace.subtitle',
  'dashboard.replace.search_label',
  'dashboard.replace.search_placeholder',
  'dashboard.replace.replace_label',
  'dashboard.replace.replace_placeholder',
  'dashboard.replace.replace_hint',
  'dashboard.replace.match_case',
  'dashboard.replace.scope_label',
  'dashboard.replace.scope_selected',
  'dashboard.replace.scope_workspace',
  'dashboard.replace.preview',
  'dashboard.replace.previewing',
  'dashboard.replace.preview_summary',
  'dashboard.replace.preview_empty',
  'dashboard.replace.preview_truncated',
  'dashboard.replace.preview_matches',
  'dashboard.replace.apply',
  'dashboard.replace.applying',
  'dashboard.replace.progress',
  'dashboard.replace.done',
  'dashboard.replace.done_replacements',
  'dashboard.replace.done_skipped',
  'dashboard.replace.done_failed',
  'dashboard.replace.undo_hint',
  'dashboard.replace.error',
  'dashboard.replace.close',
  'dashboard.replace.html_note',
  'dashboard.import.trigger',
  'dashboard.import.title',
  'dashboard.import.subtitle',
  'dashboard.import.drop_title',
  'dashboard.import.drop_hint',
  'dashboard.import.skipped',
  'dashboard.import.working',
  'dashboard.import.finished',
  'dashboard.import.counted',
  'dashboard.import.status_pending',
  'dashboard.import.status_reading',
  'dashboard.import.status_imported',
  'dashboard.import.status_failed',
  'dashboard.import.open_form',
  'dashboard.import.partial',
  'dashboard.import.over_limit',
  'dashboard.import.done',
  'dashboard.import.done_failed',
  'dashboard.import.draft_hint',
  'dashboard.import.none_usable',
  'dashboard.import.error',
  'dashboard.import.close',
  'dashboard.import.again',
  'dashboard.undo.confirm',
  'dashboard.undo.cta',
  'dashboard.undo.running',
  'dashboard.undo.done',
  'dashboard.undo.done_missing',
  'dashboard.undo.error',
  'dashboard.workspace_actions.trigger',
  'dashboard.notice.title',
  'dashboard.notice.subtitle',
  'dashboard.notice.content_label',
  'dashboard.notice.content_placeholder',
  'dashboard.notice.content_hint',
  'dashboard.notice.position_label',
  'dashboard.notice.position_end',
  'dashboard.notice.position_start',
  'dashboard.notice.scope_label',
  'dashboard.notice.scope_selected',
  'dashboard.notice.scope_workspace',
  'dashboard.notice.preview',
  'dashboard.notice.previewing',
  'dashboard.notice.preview_summary',
  'dashboard.notice.preview_already',
  'dashboard.notice.preview_empty',
  'dashboard.notice.preview_truncated',
  'dashboard.notice.row_will_change',
  'dashboard.notice.row_already',
  'dashboard.notice.apply',
  'dashboard.notice.applying',
  'dashboard.notice.progress',
  'dashboard.notice.done',
  'dashboard.notice.done_skipped',
  'dashboard.notice.done_failed',
  'dashboard.notice.undo_hint',
  'dashboard.notice.error',
  'dashboard.notice.close',
  'dashboard.export_pdf.title',
  'dashboard.export_pdf.subtitle',
  'dashboard.export_pdf.scope_label',
  'dashboard.export_pdf.scope_selected',
  'dashboard.export_pdf.scope_workspace',
  'dashboard.export_pdf.start',
  'dashboard.export_pdf.preparing',
  'dashboard.export_pdf.progress',
  'dashboard.export_pdf.ready',
  'dashboard.export_pdf.ready_summary',
  'dashboard.export_pdf.failed_forms',
  'dashboard.export_pdf.download',
  'dashboard.export_pdf.expires',
  'dashboard.export_pdf.error',
  'dashboard.export_pdf.unavailable',
  'dashboard.export_pdf.close',
  // --- Account-claim review notice (FORMY-COPY-CLAIM B) ---
  'dashboard.claim_review.title',
  'dashboard.claim_review.body',
  'dashboard.claim_review.members',
  'dashboard.claim_review.payments',
  'dashboard.claim_review.dismiss',
  'dashboard.form_card.conversion_title',
  'dashboard.form_card.trend_aria',
  // --- Trash-bulk keys already present (and locale-synced) in he/en.json ---
  'dashboard.toasts.bulk_error',
  'dashboard.toasts.force_deleted_bulk',
  'dashboard.toasts.restored_bulk',
  'dashboard.trash.clear_selection',
  'dashboard.trash.confirm_bulk_delete_body',
  'dashboard.trash.confirm_bulk_delete_title',
  'dashboard.trash.confirm_delete',
  'dashboard.trash.confirm_empty_body',
  'dashboard.trash.confirm_empty_filtered_body',
  'dashboard.trash.confirm_empty_title',
  'dashboard.trash.confirm_restore',
  'dashboard.trash.confirm_restore_all_body',
  'dashboard.trash.confirm_restore_all_filtered_body',
  'dashboard.trash.confirm_restore_all_title',
  'dashboard.trash.count_summary',
  'dashboard.trash.delete_selected',
  'dashboard.trash.deleted_relative',
  'dashboard.trash.empty_trash',
  'dashboard.trash.no_results_body',
  'dashboard.trash.no_results_title',
  'dashboard.trash.restore_all',
  'dashboard.trash.restore_selected',
  'dashboard.trash.search_placeholder',
  'dashboard.trash.select_all',
  'dashboard.trash.selected_count',
  'dashboard.trash.sort_name',
  'dashboard.trash.sort_oldest',
  'dashboard.trash.sort_recent',
]

describe('dashboard.* i18n scaffold (Phase 2)', () => {
  it('exposes the dashboard namespace in both locales', () => {
    expect(he).toHaveProperty('dashboard')
    expect(en).toHaveProperty('dashboard')
    expect(typeof (he as Record<string, unknown>).dashboard).toBe('object')
    expect(typeof (en as Record<string, unknown>).dashboard).toBe('object')
  })

  it('he and en share the exact same flat key set (drift guard)', () => {
    const heKeys = flattenKeys((he as Record<string, Json>).dashboard, 'dashboard')
    const enKeys = flattenKeys((en as Record<string, Json>).dashboard, 'dashboard')
    const onlyHe = heKeys.filter((k) => !enKeys.includes(k))
    const onlyEn = enKeys.filter((k) => !heKeys.includes(k))
    expect(onlyHe, `Keys only in he.json:\n  ${onlyHe.join('\n  ')}`).toEqual([])
    expect(onlyEn, `Keys only in en.json:\n  ${onlyEn.join('\n  ')}`).toEqual([])
  })

  it('matches the frozen contract of expected keys', () => {
    const heKeys = flattenKeys((he as Record<string, Json>).dashboard, 'dashboard').sort()
    const expected = [...EXPECTED_KEYS].sort()
    expect(heKeys).toEqual(expected)
  })

  it('has no empty or non-string leaves in either locale', () => {
    for (const [locale, dict] of [
      ['he', he],
      ['en', en],
    ] as const) {
      const leaves = flattenLeaves((dict as Record<string, Json>).dashboard, 'dashboard')
      for (const [path, value] of leaves) {
        expect(typeof value, `${locale}: ${path} must be a string`).toBe('string')
        expect(value.trim(), `${locale}: ${path} must be non-empty`).not.toBe('')
      }
    }
  })

  it('placeholder identifiers match between he and en for every leaf', () => {
    const heLeaves = new Map(flattenLeaves((he as Record<string, Json>).dashboard, 'dashboard'))
    const enLeaves = new Map(flattenLeaves((en as Record<string, Json>).dashboard, 'dashboard'))
    for (const [path, heMsg] of heLeaves) {
      const enMsg = enLeaves.get(path) ?? ''
      const hePh = extractPlaceholders(heMsg)
      const enPh = extractPlaceholders(enMsg)
      expect(
        hePh,
        `Placeholder mismatch at ${path}\n  he: {${hePh.join(',')}}\n  en: {${enPh.join(',')}}`,
      ).toEqual(enPh)
    }
  })

  it('has balanced ICU braces for every leaf in both locales', () => {
    for (const [locale, dict] of [
      ['he', he],
      ['en', en],
    ] as const) {
      const leaves = flattenLeaves((dict as Record<string, Json>).dashboard, 'dashboard')
      for (const [path, msg] of leaves) {
        expect(hasBalancedBraces(msg), `${locale}: ${path} has unbalanced braces: ${msg}`).toBe(true)
      }
    }
  })

  it('contains no stray bidirectional control characters in any leaf', () => {
    const bidi = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/
    for (const [locale, dict] of [
      ['he', he],
      ['en', en],
    ] as const) {
      const leaves = flattenLeaves((dict as Record<string, Json>).dashboard, 'dashboard')
      for (const [path, msg] of leaves) {
        expect(
          bidi.test(msg),
          `${locale}: ${path} contains a BiDi control character (directionality is handled at layout level, not per-string)`,
        ).toBe(false)
      }
    }
  })

  it('he leaves contain Hebrew characters (catches untranslated English)', () => {
    const hebrew = /[\u0590-\u05FF]/
    // Brand/structural keys that are intentionally identical across locales
    // (brand name, version prefix literal, etc.). These never need Hebrew
    // characters and must not trip the drift guard.
    const allowNonHebrew = new Set<string>([])
    const leaves = flattenLeaves((he as Record<string, Json>).dashboard, 'dashboard')
    for (const [path, msg] of leaves) {
      if (allowNonHebrew.has(path)) continue
      // Strip ICU placeholders and plural branches, then strip non-letter
      // chars; the remainder must be Hebrew (or empty, which means the leaf
      // was purely structural like `"{count}"`).
      const stripped = msg
        .replace(/\{[^}]*\}/g, '')
        .replace(/[^\p{L}]/gu, '')
      if (stripped === '') continue
      expect(
        hebrew.test(msg),
        `he: ${path} looks like it is missing Hebrew translation: "${msg}"`,
      ).toBe(true)
    }
  })
})
