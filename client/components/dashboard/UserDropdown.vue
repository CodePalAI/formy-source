<template>
  <UDropdownMenu
    v-if="user"
    :items="dropdownItems"
    :ui="{
      content: 'w-56'
    }"
    arrow
  >
    <slot :user="user" />
    
    <template #user-info>
        <div class="flex items-center gap-3">
          <img
            :src="user.photo_url"
            :alt="user.name"
            class="w-8 h-8 rounded-full"
          >
          <div class="flex-1 min-w-0">
            <p class="text-sm font-medium text-neutral-800 truncate">
              {{ user.name }}
            </p>
            <p class="text-xs text-neutral-500 truncate">
              {{ user.email }}
            </p>
          </div>
      </div>
    </template>
  </UDropdownMenu>


</template>

<script setup>
import { computed, nextTick } from "vue"
import { isMvpModeEnabled, shouldShowAdminMenuItem, shouldShowBackofficeMenuItem } from '~/lib/mvp-guards.js'

const { openUserSettings } = useAppModals()
const config = useRuntimeConfig()
const { t } = useI18n()
const route = useRoute()
const { startTour } = useDashboardTour()

const { user: userQuery, logout: logoutMutationFactory } = useAuth()
const { data: user } = userQuery()
const billingEnabled = useFeatureFlagRef('billing.enabled', false)
const isMvpMode = computed(() => isMvpModeEnabled(config.public.mvpMode, false))

// Phase 5a: LocalActor has no server-side session — prefer the
// provider-level `logout()` (cookie clear + queryClient.clear + redirect)
// and skip the `authApi.logout()` endpoint which would 404 in that mode.
const currentActor = useCurrentActor()

// Create logout mutation (JWT / Auth0 path).
const logoutMutation = logoutMutationFactory()

const logout = async () => {
  if (currentActor.isLocalActorMode?.value && typeof currentActor.logout === 'function') {
    return currentActor.logout()
  }
  // Logout mutation handles cache clearing and navigation automatically.
  // Defensive: if the mutation factory ever returned a malformed object
  // (e.g. provider mis-init), surface a structured error toast instead of
  // crashing the dropdown. The user can still close the menu and reload.
  if (typeof logoutMutation?.mutateAsync !== 'function') {
    console.error('UserDropdown: logout mutation unavailable')
    try { useAlert().error(t('dashboard.toasts.error_generic')) } catch { /* noop */ }
    return
  }
  return logoutMutation.mutateAsync()
}

/**
 * Replay the guided dashboard tour. The tour anchors only exist on `/home`, so
 * navigate there first; `waitForAnchors` then holds until those anchors are
 * actually painted, so there is no timing guess to get wrong.
 */
const replayTour = () => {
  const run = () => startTour({ waitForAnchors: true })

  if (route.name !== 'home') {
    return navigateTo({ name: 'home' })
      .then(() => nextTick())
      .then(run)
  }

  return run()
}

const dropdownItems = computed(() => {  if (!user.value) return []

  const items = []

  // User info header
  items.push([
    {
      slot: 'user-info',
      type: 'label'
    }
  ])

  // Navigation items
  const navItems = []

  // Settings
  navItems.push({
    label: t('dashboard.user.account'),
    icon: 'i-heroicons-cog-6-tooth',
    onSelect: () => openUserSettings('account')
  })

  // Remaining signed documents live in the billing tab; customers asking
  // "how much is left on my plan" never found it two levels deep.
  if (billingEnabled.value) {
    navItems.push({
      label: t('dashboard.user.billing'),
      icon: 'i-heroicons-chart-bar',
      onSelect: () => openUserSettings('billing')
    })
  }

  // Guided tour replay — the first-visit tour is auto-started from the
  // dashboard, this is the manual entry point for everyone afterwards.
  navItems.push({
    label: t('dashboard.tour.replay'),
    icon: 'i-heroicons-map',
    onSelect: replayTour
  })

  // Backoffice (admin-only) — full operational console: overview,
  // global lists, audit. Moderators still see the legacy lookup link
  // below so support flows keep working without elevating roles.
  if (shouldShowBackofficeMenuItem(user.value, isMvpMode.value)) {
    navItems.push({
      label: t('dashboard.user.backoffice'),
      icon: 'i-heroicons-shield-check',
      to: { name: 'admin' }
    })
  }

  // Admin lookup tool - moderators (incl. admins, who satisfy both)
  // retain access to the per-user support actions. Admins see this in
  // addition to the broader Backoffice link above.
  if (shouldShowAdminMenuItem(user.value, isMvpMode.value)) {
    navItems.push({
      label: t('dashboard.user.admin'),
      icon: 'i-heroicons-magnifying-glass',
      to: { name: 'admin-lookup' }
    })
  }

  if (navItems.length > 0) {
    items.push(navItems)
  }

  // Logout
  items.push([
    {
      label: t('dashboard.user.logout'),
      icon: 'i-heroicons-arrow-right-start-on-rectangle',
      onSelect: logout
    }
  ])

  return items
})
</script> 