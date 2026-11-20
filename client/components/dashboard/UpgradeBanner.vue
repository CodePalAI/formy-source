<template>
  <div
    v-if="showBanner"
    class="relative mb-6 overflow-hidden rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50/90 via-white to-accent-50/50 px-4 py-3.5 shadow-sm sm:px-5"
    data-testid="upgrade-banner"
  >
    <!-- Soft brand glow anchored to the start corner for depth without weight. -->
    <div
      class="pointer-events-none absolute -top-12 h-32 w-32 rounded-full bg-brand-300/25 blur-3xl"
      style="inset-inline-start: -2rem;"
      aria-hidden="true"
    />

    <div class="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div class="flex items-center gap-3.5 min-w-0">
        <!-- Gradient sparkle chip: the single, intentional color pop. -->
        <div
          class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-glow-brand"
          aria-hidden="true"
        >
          <UIcon name="i-heroicons-sparkles-solid" class="h-5 w-5" />
        </div>

        <div class="min-w-0">
          <p data-testid="upgrade-banner-title" class="text-sm font-semibold text-ink-900">
            {{ upgradeTitle }}
          </p>
          <p data-testid="upgrade-banner-description" class="mt-0.5 text-sm leading-relaxed text-ink-600">
            {{ upgradeDescription }}
          </p>
        </div>
      </div>

      <div class="flex flex-shrink-0 items-center gap-1.5 sm:self-center">
        <UButton
          color="primary"
          size="sm"
          icon="i-heroicons-sparkles-solid"
          :label="upgradeCta"
          @click="openSubscriptionModal({ plan: upgradeTargetKey, modal_title: $t('dashboard.sidebar.upgrade_modal_title') })"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          square
          icon="i-heroicons-x-mark"
          :aria-label="$t('dashboard.upgrade_banner.close')"
          :title="$t('dashboard.upgrade_banner.close')"
          @click="dismissBanner"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { useUpgradeNudge } from '~/composables/useUpgradeNudge'
import { buysForWorkspace } from '~/lib/billing/quota-owner.js'

/**
 * Not mounted on the dashboard any more. `/home` already carries the same
 * offer in the sidebar card, and a second full-width version of it above the
 * form list was the loudest thing on a surface whose job is "open a form".
 * The component is kept intact — it is upstream-pinned (see PATCHES.md) and
 * still the ready-made banner for any surface that needs one.
 */

const COOKIE_NAME = 'upgrade_banner_dismissed'
const COOKIE_EXPIRY_DAYS = 7

// Composables
const { openSubscriptionModal } = useAppModals()

// Cookie state
const dismissedCookie = useCookie(COOKIE_NAME, {
  default: () => false,
  maxAge: COOKIE_EXPIRY_DAYS * 24 * 60 * 60, // Nuxt's maxAge is in seconds
  sameSite: 'lax',
  secure: true,
  httpOnly: false
})

// Computed
const { current: workspace } = useCurrentWorkspace()
// Formy cloud runs with SELF_HOSTED=true, so `billing.enabled` (Paddle
// configured) — not `!self_hosted` — is the authoritative "is the paywall
// live" signal. Mirrors the ProTag upgrade affordance. A true self-hoster
// without Paddle reports billing.enabled=false (and is Pro anyway), so the
// banner stays hidden for them.
const billingEnabled = useFeatureFlagRef('billing.enabled')

// The offer is shared with the sidebar card, so both surfaces name the same
// next plan and describe it with the same words.
const {
  hasNudge,
  targetKey: upgradeTargetKey,
  title: upgradeTitle,
  description: upgradeDescription,
  cta: upgradeCta,
} = useUpgradeNudge(() => workspace.value?.plan_tier)

const showBanner = computed(() => {
  return (
    !dismissedCookie.value &&
    Boolean(workspace.value) &&
    // Nothing to offer a workspace already on the top tier.
    hasNudge.value &&
    // The workspace's plan is its account owner's to buy; anyone else would
    // be offered a purchase that does not change it.
    buysForWorkspace(workspace.value) &&
    billingEnabled.value
  )
})

const dismissBanner = () => {
  dismissedCookie.value = true
}
</script> 