import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Phase 3 — static rewire invariants.
 *
 * These assertions pin the Hebrew/RTL dashboard chrome rewire so any
 * regression (hardcoded English / Hebrew label re-introduced, `text-left`
 * re-introduced, `<bdi>` removed from numeric cells, i18n wiring dropped)
 * is caught before it ships — without needing a Nuxt runtime harness.
 */

const ROOT = join(__dirname, '..', '..')
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')

interface RewireSpec {
  label: string
  file: string
  /** Substrings that MUST be present after the rewire. */
  mustContain: string[]
  /** Substrings that MUST NOT be present after the rewire. */
  mustNotContain: string[]
}

const REWIRE_SPECS: RewireSpec[] = [
  {
    label: 'AppSidebar.vue',
    file: 'components/layouts/AppSidebar.vue',
    mustContain: [
      "useI18n()",
      "t('dashboard.sidebar.create_form')",
      "t('dashboard.sidebar.home')",
      // The card's title, line and CTA come from `useUpgradeNudge`, which
      // derives them from the plan matrix so the card names the workspace's
      // actual next plan instead of a hardcoded one.
      'useUpgradeNudge',
      "t('dashboard.sidebar.upgrade_modal_title')",
    ],
    mustNotContain: [
      "label: 'Create Form'",
      "label: 'Home'",
      "label: 'Templates'",
      "label: 'Upgrade to Pro'",
      "modal_title: 'Upgrade to Pro plan'",
    ],
  },
  {
    label: 'BaseSidebar.vue',
    file: 'components/layouts/BaseSidebar.vue',
    mustContain: [
      "$t('dashboard.sidebar.toggle_menu_aria')",
    ],
    mustNotContain: [
      '>OpnForm<',
      '> v{{ version }}',
      "dashboard.sidebar.brand",
      "dashboard.sidebar.version_prefix",
    ],
  },
  {
    label: 'WorkspaceDropdown.vue',
    file: 'components/dashboard/WorkspaceDropdown.vue',
    mustContain: [
      "useI18n()",
      "$t('dashboard.workspace.settings')",
      "$t('dashboard.workspace.invite_members')",
      "$t('dashboard.workspace.create')",
      // Phase 5b/5e: plan label is tier-aware — the key is built dynamically
      // from PLAN_TEXT_KEY[plan_tier] rather than a literal free/pro call.
      "t(`dashboard.workspace.${key}`)",
      "free: 'free_plan'",
      "pro: 'pro_plan'",
      "t('dashboard.workspace.member_count'",
      'useWorkspaceCreationGate',
      'requestWorkspaceUpgrade()',
      'text-start',
    ],
    mustNotContain: [
      'text-left',
      "label=\"Settings\"",
      "label=\"Invite Members\"",
      "label=\"Create Workspace\"",
      "? 'Pro Plan' : 'Free Plan'",
      "'Upgrade to create additional workspaces'",
      "'Upgrade to invite users to your workspace'",
    ],
  },

  {
    label: 'useWorkspaceCreationGate.js',
    file: 'components/workspaces/useWorkspaceCreationGate.js',
    mustContain: [
      'workspace.value?.limits',
      'openPlanLimitUpgrade({',
      "code: 'workspaces'",
      "feature: 'workspaces'",
      'minimumTierForLimit',
      'billing.enabled',
    ],
    mustNotContain: [
      "openSubscriptionModal",
      "!user.value?.is_pro",
    ],
  },
  {
    label: 'UserDropdown.vue',
    file: 'components/dashboard/UserDropdown.vue',
    mustContain: [
      "useI18n()",
      "t('dashboard.user.account')",
      "t('dashboard.user.admin')",
      "t('dashboard.user.logout')",
    ],
    mustNotContain: [
      "label: 'Settings'",
      "label: 'Admin'",
      "label: 'Logout'",
    ],
  },
  {
    label: 'UpgradeBanner.vue',
    file: 'components/dashboard/UpgradeBanner.vue',
    mustContain: [
      // Title, description and CTA are no longer literal keys here: they come
      // from `useUpgradeNudge`, which derives them from the plan matrix so the
      // banner names the workspace's actual next plan.
      "useUpgradeNudge",
      "$t('dashboard.upgrade_banner.close')",
      "$t('dashboard.sidebar.upgrade_modal_title')",
    ],
    mustNotContain: [
      'title="Discover our Pro plan"',
      "label: 'Upgrade now'",
      "label: 'Close'",
      "modal_title: 'Upgrade to Pro plan'",
    ],
  },
  {
    label: 'FormCard.vue',
    file: 'components/pages/home/FormCard.vue',
    mustContain: [
      "$t('dashboard.forms.stats.views')",
      "$t('dashboard.forms.stats.submissions')",
      "$t('dashboard.form_card.updated_title')",
      "$t('dashboard.form_card.open_responses'",
      // Phase 4.5 polish: bdi wrappers still isolate the digits, but the
      // tags now also pin tabular-nums so column widths don't jitter when
      // counts cross digit boundaries (9 → 10, 99 → 100).
      'formatNumber(form.views_count)',
      'formatNumber(form.submissions_count)',
      '<bdi class="tabular-nums',
    ],
    mustNotContain: [
      'title="Last updated"',
      'title="Form views"',
      'title="Form submissions"',
      '${formatNumberWithCommas(form.views_count)} views',
      '${formatNumberWithCommas(form.submissions_count)} submissions',
    ],
  },
  {
    label: 'ExtraMenu.vue',
    file: 'components/pages/forms/show/ExtraMenu.vue',
    mustContain: [
      "useI18n()",
      "t('dashboard.form_card.menu.view_live')",
      "t('dashboard.form_card.menu.share')",
      "t('dashboard.form_card.menu.edit')",
      "t('dashboard.form_card.menu.duplicate')",
      "t('dashboard.form_card.menu.create_template')",
      "t('dashboard.form_card.menu.switch_workspace')",
      "t('dashboard.form_card.menu.trash')",
      "$t('dashboard.form_card.delete_modal.title')",
      "$t('dashboard.form_card.delete_modal.body')",
      "$t('dashboard.form_card.delete_modal.cancel')",
      "$t('dashboard.form_card.delete_modal.confirm')",
      "t('dashboard.form_card.copied_toast')",
      "showDraftPublishWarning(user.value, 'dashboard.form_card.draft_warning')",
      "t('dashboard.toasts.error_duplicate')",
      "t('dashboard.toasts.error_delete')",
    ],
    mustNotContain: [
      "label: 'פתיחת טופס'",
      "label: 'מחיקת טופס'",
      'useAlert().success("הועתק")',
      'title="מחיקת טופס"',
    ],
  },
  {
    label: 'useSharedNavigation.js',
    file: 'composables/components/useSharedNavigation.js',
    mustContain: [
      "useI18n()",
      "t('dashboard.sidebar.sections.help')",
      "t('dashboard.sidebar.contact_support')",
    ],
    mustNotContain: [
      "name: 'Product'",
      "name: 'Help'",
      "label: \"What's new\"",
      "t('dashboard.sidebar.sections.product')",
      "t('dashboard.sidebar.whats_new')",
      "t('dashboard.sidebar.roadmap')",
      "label: 'Roadmap'",
      "t('dashboard.sidebar.feature_requests')",
      "label: 'Feature Requests'",
      "t('dashboard.sidebar.help_center')",
      "label: 'Help Center'",
      "t('dashboard.sidebar.api_docs')",
      "label: 'API Docs'",
      "label: 'Contact Support'",
    ],
  },
]

describe('Phase 3 — dashboard chrome rewire invariants', () => {
  for (const spec of REWIRE_SPECS) {
    describe(spec.label, () => {
      const src = read(spec.file)

      for (const needle of spec.mustContain) {
        it(`contains expected token: ${needle}`, () => {
          expect(
            src.includes(needle),
            `Expected ${spec.file} to contain \`${needle}\``,
          ).toBe(true)
        })
      }

      for (const needle of spec.mustNotContain) {
        it(`no longer contains legacy token: ${needle}`, () => {
          expect(
            src.includes(needle),
            `Expected ${spec.file} to NOT contain \`${needle}\``,
          ).toBe(false)
        })
      }
    })
  }
})
