<template>
  <BaseSidebar ref="sidebar" surface="sidebar-rail" navigation-id="primary-navigation">
    <!-- Header Slot -->
    <template #header="headerSlot">
      <!-- Workspace Dropdown -->
      <div class="min-w-0 flex-1">
        <WorkspaceDropdown>
          <template #default="{ workspace }">
            <button
              v-if="workspace"
              type="button"
              class="group flex w-full min-w-0 items-center gap-2.5 rounded-xl border border-transparent px-2 py-1 text-start t-fast hover:border-ink-200/70 hover:bg-white hover:shadow-xs dark:hover:bg-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              :aria-label="$t('dashboard.workspace.switch')"
            >
              <WorkspaceIcon
                :workspace="workspace"
                size="h-7 w-7"
                class="shadow-xs ring-1 ring-black/5"
              />
              <!-- Name and plan stack vertically: the single-line variant made
                   the badge fight the workspace name for the same 140px, so
                   every real workspace title truncated after ~8 characters. -->
              <span class="flex min-w-0 flex-1 flex-col gap-px">
                <span class="flex min-w-0 items-center gap-1">
                  <span
                    class="min-w-0 truncate text-sm font-semibold leading-tight text-ink-900"
                    dir="auto"
                    :title="workspace.name"
                  >
                    {{ workspace.name }}
                  </span>
                  <UIcon
                    name="i-heroicons-chevron-up-down"
                    class="h-3.5 w-3.5 shrink-0 text-ink-400 t-fast group-hover:text-ink-600"
                    aria-hidden="true"
                  />
                </span>
                <UBadge
                  v-if="workspacePlanBadge"
                  data-testid="sidebar-workspace-plan-badge"
                  class="w-fit gap-0.5 px-1.5 py-0 text-[10px] font-semibold leading-[16px]"
                  size="xs"
                  variant="subtle"
                  :color="workspacePlanBadge.color"
                  :icon="workspacePlanBadge.icon"
                >
                  {{ workspacePlanBadge.label }}
                </UBadge>
              </span>
            </button>
          </template>
        </WorkspaceDropdown>
      </div>
      
      <!-- On a phone the sidebar's upgrade card only exists inside the closed
           menu, so half of our users never saw a plan unless a limit stopped
           them. A small chip in the top bar keeps the way to one tap; its
           ::before takes the tap target to 44px without growing the chip. -->
      <button
        v-if="showMobileUpgrade && !headerSlot?.isMobileMenuOpen"
        data-testid="mobile-header-upgrade"
        type="button"
        class="relative inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-brand-50 px-3 text-xs font-semibold text-brand-700 ring-1 ring-brand-200 t-fast before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-brand-950 dark:text-brand-300 dark:ring-brand-900 sm:hidden"
        @click="onUpgradePromptClick('app_mobile_header_upgrade_click')"
      >
        <UIcon :name="cardIcon" class="h-3.5 w-3.5" aria-hidden="true" />
        {{ mobileChipLabel }}
      </button>

      <!-- User Dropdown -->
      <div class="flex shrink-0 items-center gap-2">
        <UserDropdown>
          <template #default="{ user }">
            <button
              data-testid="sidebar-user-menu"
              data-tour-replay="dashboard"
              type="button"
              class="flex items-center gap-2 rounded-full p-1 t-fast hover:bg-white hover:shadow-xs dark:hover:bg-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
              :aria-label="$t('dashboard.user.account')"
              :title="$t('dashboard.user.account')"
            >
              <img
                data-testid="sidebar-user-avatar"
                :src="user?.photo_url"
                class="h-7 w-7 rounded-full object-cover ring-1 ring-ink-200 t-fast hover:ring-brand-300"
                :alt="user?.name"
              >
            </button>
          </template>
        </UserDropdown>
      </div>
      <div v-if="isTemplateWorkspace" class="flex shrink-0 items-center gap-1 sm:hidden" data-testid="template-workspace-header-tools">
        <div id="template-workspace-support-dock" />
        <div id="template-workspace-admin-dock" />
      </div>
    </template>

    <!-- Navigation Slot -->
    <template #navigation>
      <!-- The one thing people come here to do gets the only solid button in
           the rail. It used to be a ghost row indistinguishable from "trash",
           which left the sidebar with no primary action at all. -->
      <NavigationList
        :items="primaryActionItems"
        button-class="w-full justify-start gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold shadow-[0_8px_20px_-12px_rgba(37,99,235,0.95)] t-fast hover:bg-brand-600 hover:shadow-[0_12px_26px_-12px_rgba(37,99,235,1)] admin-dark:hover:bg-brand-300 active:translate-y-px"
        kbd-class="bg-white/20 text-white ring-0 shadow-none admin-dark:bg-neutral-950/10 admin-dark:text-neutral-900"
        tracking-name="sidebar_nav_click"
        :tracking-properties="(item) => ({ label: item.label })"
        @item-click="handleItemClick"
      />

      <div
        class="my-3 h-px bg-gradient-to-l from-transparent via-ink-200/80 to-transparent"
        aria-hidden="true"
      />

      <div 
        v-for="section in navigationSections" 
        :key="section.id"
        :class="[
          // The last group (trash, support) sinks to the bottom of the rail so
          // destructive and secondary destinations never sit in the scan path.
          section.atBottom ? 'mt-auto pt-2' : ''
        ]"
      >
        <div
          v-if="section.separated"
          class="my-3 h-px bg-gradient-to-l from-transparent via-ink-200/80 to-transparent"
          aria-hidden="true"
        />

        <!-- Section Title (if exists) -->
        <h3 
          v-if="section.name"
          class="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.06em] text-ink-500"
        >
          {{ section.name }}
        </h3>
        
        <!-- Section Items -->
        <NavigationList
          :items="section.items"
          button-class="w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium t-fast"
          tracking-name="sidebar_nav_click"
          :tracking-properties="(item) => ({ label: item.label })"
          @item-click="handleItemClick"
        />
      </div>
    </template>

    <template #footer-top>
      <!--
        Tier-aware upgrade nudge. It offers the *next* rung on the ladder rather
        than pushing one plan at everyone: a Free workspace is asked to move to
        Lite, a Lite workspace to Basic, and so on. Title, line and price all
        come from `useUpgradeNudge`, which derives them from the plan matrix, so
        a capability added to the backend starts selling itself here.

        It stays quieter than the "new form" button on purpose — a second solid
        brand block in a 256px rail turns the upsell into the loudest thing on
        the dashboard.
      -->
      <button
        v-if="showSidebarCard"
        data-testid="sidebar-upgrade-prompt"
        :data-state="cardState"
        type="button"
        :class="[
          'group relative block w-full overflow-hidden rounded-xl p-3 text-start ring-1 t-default hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 active:translate-y-0',
          isEndingSoon
            ? 'bg-gradient-to-br from-amber-50 via-white to-amber-50/60 ring-amber-200 hover:ring-amber-300 hover:shadow-[0_14px_30px_-18px_rgba(217,119,6,0.6)] focus-visible:outline-amber-600 dark:from-amber-950 dark:via-neutral-900 dark:to-neutral-900 dark:ring-amber-900'
            : 'bg-gradient-to-br from-brand-50 via-white to-accent-50/70 ring-brand-100 hover:ring-brand-200 hover:shadow-[0_14px_30px_-18px_rgba(37,99,235,0.75)] focus-visible:outline-brand-500 dark:from-brand-950 dark:via-neutral-900 dark:to-neutral-900 dark:ring-brand-900 dark:hover:ring-brand-800',
        ]"
        @click="onUpgradePromptClick()"
      >
        <span
          :class="[
            'pointer-events-none absolute -top-10 h-24 w-24 rounded-full blur-2xl',
            isEndingSoon ? 'bg-amber-300/25' : 'bg-brand-300/25',
          ]"
          style="inset-inline-end: -2rem;"
          aria-hidden="true"
        />

        <span class="relative flex items-center gap-2">
          <span
            :class="[
              'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white shadow-sm',
              isEndingSoon ? 'bg-amber-500' : 'bg-brand-gradient',
            ]"
            aria-hidden="true"
          >
            <UIcon :name="cardIcon" class="h-3.5 w-3.5" />
          </span>
          <span
            data-testid="sidebar-upgrade-prompt-title"
            class="min-w-0 flex-1 text-sm font-semibold leading-snug text-ink-900"
          >
            {{ upgradeTitle }}
          </span>
        </span>

        <span
          data-testid="sidebar-upgrade-prompt-description"
          class="relative mt-1.5 block text-xs leading-5 text-ink-600"
        >
          {{ upgradeDescription }}
        </span>

        <span
          :class="[
            'relative mt-2.5 flex items-center justify-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold shadow-xs ring-1 t-fast dark:bg-neutral-800 group-hover:text-white',
            isEndingSoon
              ? 'text-amber-800 ring-amber-200 dark:text-amber-300 dark:ring-amber-900 group-hover:bg-amber-700 group-hover:ring-amber-700'
              : 'text-brand-700 ring-brand-200/80 dark:text-brand-300 dark:ring-brand-900 group-hover:bg-brand-600 group-hover:ring-brand-600',
          ]"
        >
          {{ upgradeCta }}
          <!-- Flipping the wrapper (not the icon) keeps the hover nudge
               pointing along the reading direction in both LTR and RTL. -->
          <span class="inline-flex rtl:rotate-180" aria-hidden="true">
            <UIcon
              name="i-heroicons-arrow-right"
              class="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
            />
          </span>
        </span>

        <span
          v-if="upgradePriceHint"
          data-testid="sidebar-upgrade-prompt-price"
          class="relative mt-1.5 block text-center text-[11px] leading-4 text-ink-500"
        >
          {{ upgradePriceHint }}
        </span>
      </button>

      <!-- After "not now" the plan nudge is back in the card, and the trial
           stays one quiet link away. -->
      <NuxtLink
        v-if="showQuietTrialLink"
        :to="TRIAL_PAGE"
        data-testid="sidebar-trial-quiet-link"
        class="mt-2 block rounded-md px-1 text-center text-xs font-medium text-brand-700 underline-offset-2 t-fast hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:text-brand-300"
        @click="logTrialLink('sidebar_quiet')"
      >
        {{ t('dashboard.plan_trial.offer.sidebar_quiet', { plan: offerPlanName }) }}
      </NuxtLink>
    </template>
  </BaseSidebar>
</template>

<script setup>
import BaseSidebar from "~/components/layouts/BaseSidebar.vue"
import WorkspaceDropdown from "~/components/dashboard/WorkspaceDropdown.vue"
import WorkspaceIcon from "~/components/workspaces/WorkspaceIcon.vue"
import UserDropdown from "~/components/dashboard/UserDropdown.vue"
import NavigationList from "~/components/global/NavigationList.vue"
import { useSharedNavigation } from "~/composables/components/useSharedNavigation"
import { useUpgradeNudge } from "~/composables/useUpgradeNudge"
import { usePlanTrial } from "~/composables/usePlanTrial"
import { usePlanTrialOffer } from "~/composables/usePlanTrialOffer"
import { buysForWorkspace } from "~/lib/billing/quota-owner.js"
import { useTemplateWorkspaceDock } from "~/composables/components/useTemplateWorkspaceDock"
import { useStudioGate } from "~/composables/studio/useStudioGate"
import { useAnnualReportGate } from "~/composables/annual-report/useAnnualReportGate"
import { useReviewGate } from "~/composables/review/useReviewGate"
import { useEmployeesGate } from "~/composables/employees/useEmployeesGate"

const route = useRoute()
const { isTemplateWorkspace } = useTemplateWorkspaceDock(route)
const sidebar = ref(null)
const { t } = useI18n()

const { sharedNavigationSections, createNavItem } = useSharedNavigation()

const { current: workspace } = useCurrentWorkspace()
// Document Studio is offered by `GET /studio/{workspace}/access` (an
// allowlist, and global admins): absent, not locked, for every workspace
// without it — the API gates on the same answer. Closed for now by its power
// switch, it stays, and leads to the studio's calm "closed for now".
const { enabled: studioEnabled, paused: studioPaused } = useStudioGate()
const { enabled: annualReportsEnabled } = useAnnualReportGate()
// "עין שנייה" (proposal review) is a per-workspace pilot behind the
// `review:access` allowlist; absent, not locked, for everyone else.
const { enabled: reviewEnabled } = useReviewGate()
// Employee onboarding (קליטת עובדים) is the `employee_onboarding` account
// flag, with no staff bypass; absent, not locked, for everyone else.
const { enabled: employeesEnabled } = useEmployeesGate()
// Formy cloud runs with SELF_HOSTED=true, so gate the upgrade CTA on
// `billing.enabled` (Paddle configured) rather than `!self_hosted` — the
// latter wrongly hid the upsell on cloud. Matches the ProTag affordance.
const billingEnabled = useFeatureFlagRef('billing.enabled')
// The card sells this workspace's plan, which only its account owner can buy:
// a member's purchase would not change it, and a co-admin's would start a
// second subscription and move the workspace onto it. Their plan walls say
// to ask the account owner, so the chrome offers them nothing.
const canBuy = computed(() => buysForWorkspace(workspace.value))
const { enabled: dashboardFullModeEnabled } = useDashboardFullMode()
const { openSubscriptionModal } = useAppModals()
// The same offer the dashboard-home banner renders, so the two surfaces cannot
// name different plans.
const {
  hasNudge,
  targetKey: nudgeTargetKey,
  title: nudgeTitle,
  description: nudgeDescription,
  cta: nudgeCta,
  priceHint: nudgePriceHint,
} = useUpgradeNudge(() => workspace.value?.plan_tier)

// On the signature-form trial the workspace reads as the trial's plan, so the
// ladder would pitch the rung above it. The card instead names the trial and
// offers to keep the plan being tried.
const {
  tier: trialTier,
  planName: trialPlanName,
  title: trialTitle,
  daysLeft: trialDaysLeft,
  endsAtLabel: trialEndsAtLabel,
  endingSoon: trialEndingSoon,
  freeSigned: trialFreeSigned,
  collectsSignatures: trialCollectsSignatures,
  checkoutTier: trialCheckoutTier,
  checkoutPlanName: trialCheckoutPlanName,
  appliesToWorkspace,
} = usePlanTrial()
// The trial belongs to the user, but the card and badge describe the current
// workspace: only one they administer, on the trial's plan, runs on it.
const isTrial = computed(() => appliesToWorkspace(workspace.value))
// The trial's last days: the card turns into the warning, with the plan that
// fits the trial's use, as the reminder email does.
const isEndingSoon = computed(() => isTrial.value && trialEndingSoon.value)

// Before the trial: a Free workspace this user runs, with a published
// signature form, is offered it here until they say "not now". The card only
// opens the explanation; nothing starts from the sidebar.
const TRIAL_PAGE = { name: 'plan-trial', query: { surface: 'sidebar' } }
const {
  available: offerAvailable,
  hasSignatureForm: offerHasSignatureForm,
  dismissed: offerDismissed,
  planName: offerPlanName,
  title: offerTitle,
  freeSigned: offerFreeSigned,
  trialSigned: offerTrialSigned,
  reasons: offerReasons,
  markShown: markTrialOfferShown,
  inlineShown: offerInlineShown,
} = usePlanTrialOffer()
const trialOfferFits = computed(() => offerAvailable.value
  && offerHasSignatureForm.value
  && canBuy.value
  && workspace.value?.is_admin === true
  && workspace.value?.plan_tier === 'free')
const isTrialOffer = computed(() => trialOfferFits.value && !offerDismissed.value)
const showQuietTrialLink = computed(() => trialOfferFits.value && offerDismissed.value && showUpgradePrompt.value)

const cardState = computed(() => {
  if (isEndingSoon.value) return 'trial_ending'
  if (isTrial.value) return 'trial'
  if (isTrialOffer.value) return 'trial_offer'
  return 'nudge'
})
const cardIcon = computed(() => {
  if (isEndingSoon.value) return 'i-heroicons-clock'
  if (isTrialOffer.value) return 'i-lucide-signature'
  return 'i-heroicons-sparkles-solid'
})

const upgradeTargetKey = computed(() => {
  if (isEndingSoon.value) return trialCheckoutTier.value
  return isTrial.value ? trialTier.value : nudgeTargetKey.value
})
const upgradeTitle = computed(() => {
  if (isEndingSoon.value) {
    return t('dashboard.plan_trial.ending.title', { plan: trialPlanName.value, count: trialDaysLeft.value }, trialDaysLeft.value)
  }
  if (isTrial.value) return trialTitle.value
  return isTrialOffer.value ? offerTitle.value : nudgeTitle.value
})
const upgradeDescription = computed(() => {
  if (isEndingSoon.value) {
    return trialCollectsSignatures.value
      ? t('dashboard.plan_trial.ending.sidebar', { date: trialEndsAtLabel.value, free: trialFreeSigned.value })
      : t('dashboard.plan_trial.ending.sidebar_plain', { date: trialEndsAtLabel.value })
  }
  if (isTrial.value) {
    return trialCollectsSignatures.value
      ? t('dashboard.plan_trial.sidebar_description', { free: trialFreeSigned.value })
      : t('dashboard.plan_trial.sidebar_description_plain')
  }
  if (isTrialOffer.value) {
    return offerTrialSigned.value === null
      ? offerReasons.value[0] ?? ''
      : t('dashboard.plan_trial.offer.sidebar_description', { trial: offerTrialSigned.value, free: offerFreeSigned.value })
  }
  return nudgeDescription.value
})
const upgradeCta = computed(() => {
  if (isEndingSoon.value) return t('dashboard.plan_trial.ending.cta', { plan: trialCheckoutPlanName.value })
  if (isTrial.value) return t('dashboard.plan_trial.cta', { plan: trialPlanName.value })
  return isTrialOffer.value ? t('dashboard.plan_trial.offer.sidebar_cta') : nudgeCta.value
})
const upgradePriceHint = computed(() => (isTrial.value || isTrialOffer.value ? '' : nudgePriceHint.value))
const mobileChipLabel = computed(() => (isTrialOffer.value
  ? t('dashboard.plan_trial.offer.mobile_chip')
  : t('dashboard.sidebar.mobile_upgrade')))

// Per-tier badge styling so the sidebar always reflects the workspace's
// *current* plan (Free included) rather than a binary Pro/none flag. Free
// reads as the neutral, icon-less baseline; paid tiers get the brand color +
// sparkle. Labels are localized per tier under `dashboard.workspace.plan_badge`.
const PLAN_BADGE_STYLE = {
  free: { color: 'neutral', icon: undefined },
  lite: { color: 'primary', icon: 'i-heroicons-sparkles-solid' },
  basic: { color: 'primary', icon: 'i-heroicons-sparkles-solid' },
  pro: { color: 'primary', icon: 'i-heroicons-sparkles-solid' },
  enterprise: { color: 'primary', icon: 'i-heroicons-sparkles-solid' }
}

const workspacePlanBadge = computed(() => {
  const tier = workspace.value?.plan_tier
  if (!tier || !(tier in PLAN_BADGE_STYLE)) {
    return null
  }

  const style = PLAN_BADGE_STYLE[tier]
  const label = t(`dashboard.workspace.plan_badge.${tier}`)
  return {
    label: isTrial.value ? t('dashboard.plan_trial.badge', { plan: label }) : label,
    color: style.color,
    icon: style.icon
  }
})

// Only workspaces that pay nothing get the generic upsell. Paying customers on
// Lite or Basic already chose a plan, so nudging them from the sidebar chrome
// reads as nagging — their upgrade path lives on the plan-limit prompts and the
// pricing page instead.
const showUpgradePrompt = computed(() => {
  return (
    Boolean(workspace.value) &&
    // Nothing left to sell a workspace already on the top tier.
    (hasNudge.value || isTrial.value) &&
    // Only the account owner buys the workspace's plan.
    canBuy.value &&
    billingEnabled.value
  )
})

// Paying workspaces already chose a plan; the top-bar chip is for those that
// have not, including an account trying a plan for free.
const showMobileUpgrade = computed(() => showUpgradePrompt.value
  && (workspace.value?.plan_tier === 'free' || isTrial.value))

// The share page makes the trial offer in full, and confirms it in place once
// accepted; the sidebar card would only repeat it beside itself.
const showSidebarCard = computed(() => showUpgradePrompt.value && !offerInlineShown.value)

watch(() => isTrialOffer.value && showSidebarCard.value, (shown) => {
  if (shown) markTrialOfferShown('sidebar')
}, { immediate: true })

function logTrialLink(placement) {
  useAmplitude().logEvent('plan_trial_offer_link_click', { surface: 'sidebar', placement })
}

function onUpgradePromptClick(event = 'app_sidebar_upgrade_prompt_click') {
  if (isTrialOffer.value) {
    logTrialLink(event === 'app_mobile_header_upgrade_click' ? 'mobile_chip' : 'card')
    return navigateTo(TRIAL_PAGE)
  }
  openUpgradeModal(event)
}

function openUpgradeModal(event = 'app_sidebar_upgrade_prompt_click') {
  if (isEndingSoon.value) useAmplitude().logEvent(event, { trial_phase: 'ending' })
  else useAmplitude().logEvent(event)
  openSubscriptionModal({
    plan: upgradeTargetKey.value,
    ...(isEndingSoon.value ? { yearly: true } : {}),
    modal_title: isEndingSoon.value ? upgradeCta.value : t('dashboard.sidebar.upgrade_modal_title'),
  })
}

// Check if current route matches a prefix
function isActiveRoute(prefix) {
  if (!prefix) return false
  return route.name?.startsWith(prefix)
}

// The primary action lives outside the grouped navigation so it can be styled
// as a real CTA. It stays a NavigationList item (not bare markup) to keep the
// focused-navigation `N` shortcut, interaction prefetch and click tracking.
const primaryActionItems = computed(() => [
  createNavItem({
    label: t('dashboard.sidebar.create_form'),
    icon: 'i-heroicons-plus',
    to: { name: 'forms-create' },
    active: isActiveRoute('forms-create'),
    color: 'primary',
    variant: 'solid',
    activeVariant: 'solid',
    kbd: ['N'],
  }),
])

// Navigation sections structure. Destinations are grouped by what the user is
// thinking about — their forms, then the people they send them to — instead of
// one flat list with the recycle bin wedged in the middle of it.
const navigationSections = computed(() => {
  const mainSections = [
    {
      id: 'forms',
      items: [
        createNavItem({
          label: t('dashboard.sidebar.home'),
          icon: 'i-heroicons-home',
          to: { name: 'home' },
          // A form's management screens (`/forms/{slug}/show/…`) have no sidebar
          // entry of their own — they are opened from the forms list, which is
          // what the breadcrumb says too ("הטפסים שלי › ניהול הטופס ״X״"). Without
          // this the sidebar highlight disappears at exactly the moment the page
          // gets deepest, leaving no answer to "which part of the app am I in?".
          active: isActiveRoute('home') || isActiveRoute('forms-slug-show')
        }),
        createNavItem({
          label: t('dashboard.sidebar.templates'),
          icon: 'i-heroicons-document-duplicate',
          to: { name: 'templates-my-templates' },
          active: isActiveRoute('templates')
        }),
      ]
    },
    ...(studioEnabled.value || studioPaused.value ? [{
      id: 'studio',
      separated: true,
      items: [
        createNavItem({
          label: t('studio.title'),
          icon: 'i-heroicons-document-text',
          to: { name: 'studio' },
          'data-testid': 'sidebar-studio',
          active: isActiveRoute('studio')
        }),
      ]
    }] : []),
    ...(employeesEnabled.value ? [{
      id: 'employees',
      separated: true,
      items: [
        createNavItem({
          label: t('employees.nav.label'),
          icon: 'i-heroicons-identification',
          to: { name: 'employees' },
          'data-testid': 'sidebar-employees',
          active: isActiveRoute('employees')
        }),
      ]
    }] : []),
    ...(reviewEnabled.value ? [{
      id: 'review',
      separated: true,
      items: [
        createNavItem({
          label: t('review.sidebar'),
          icon: 'i-heroicons-document-magnifying-glass',
          to: { name: 'review' },
          'data-testid': 'sidebar-review',
          active: isActiveRoute('review')
        }),
      ]
    }] : []),
    ...(annualReportsEnabled.value ? [{
      id: 'annual-reports',
      separated: true,
      items: [
        createNavItem({
          label: t('annual_report.nav'),
          icon: 'i-heroicons-document-check',
          to: { name: 'annual-reports' },
          'data-testid': 'sidebar-annual-reports',
          active: isActiveRoute('annual-reports')
        }),
      ]
    }] : []),
    // Address book and bulk send sit beside the forms list rather than
    // inside a form: both are workspace-level and are reached when the user
    // is thinking about people, not about a particular document.
    {
      id: 'people',
      separated: true,
      items: [
        createNavItem({
          label: t('contacts.title'),
          icon: 'i-heroicons-user-group',
          to: { name: 'contacts' },
          active: isActiveRoute('contacts')
        }),
        createNavItem({
          label: t('bulk_send.title'),
          icon: 'i-heroicons-paper-airplane',
          planFeature: 'bulk_send',
          to: { name: 'bulk-send' },
          // Anchor for the contacts tour, which ends by pointing at the screen
          // the address book exists to feed. Unknown keys are spread onto the
          // rendered button by `NavigationList`.
          'data-tour': 'nav-bulk-send',
          active: isActiveRoute('bulk-send')
        }),
      ]
    },
  ]

  // Everything below the fold: recovery and support. The first of them carries
  // the `mt-auto` + divider, whichever one actually renders.
  const bottomSections = [
    ...(dashboardFullModeEnabled.value ? [{
      id: 'archive',
      items: [createNavItem({
        label: t('dashboard.trash.title'),
        icon: 'i-heroicons-trash',
        to: { name: 'trash' },
        active: isActiveRoute('trash')
      })]
    }] : []),
    ...sharedNavigationSections.value.map((section) => ({
      id: section.name || 'shared',
      ...section
    })),
  ].map((section, index) => ({
    ...section,
    atBottom: index === 0,
    // Each bottom group gets its own line, so the help title heads its item, not the trash above it
    separated: true,
  }))

  return [...mainSections, ...bottomSections]
})

function handleItemClick(_item) {
  if (sidebar.value && sidebar.value.isMobileMenuOpen) {
    sidebar.value.isMobileMenuOpen = false
  }
}
</script> 