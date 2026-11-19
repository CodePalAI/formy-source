<template>
  <div class="px-4 py-4 sm:px-6 lg:px-8" :class="{ 'email-workbench': isEmailsWorkbench }">
    <AppBreadcrumbs :items="breadcrumbs" :class="{ 'hidden sm:block': hasWorkbenchTools }" />

    <header class="mb-4 flex flex-col gap-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h1 class="font-semibold text-neutral-900 dark:text-neutral-100" :class="hasWorkbenchTools ? 'text-base sm:text-2xl' : 'text-2xl'">
            {{ t('admin.backoffice.title') }}
          </h1>
          <!--
            A moderator can only open the lookup tab, so the full-console
            subtitle would describe an overview, system lists and an audit log
            they have no way to reach.
          -->
          <p class="text-sm text-neutral-500" :class="{ 'hidden sm:block': hasWorkbenchTools }">
            {{ isAdmin ? t('admin.backoffice.subtitle') : t('admin.backoffice.subtitle_moderator') }}
          </p>
        </div>

        <div class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-magnifying-glass"
            class="gap-2"
            :aria-label="t('admin.backoffice.palette.open')"
            data-testid="backoffice-palette-trigger"
            @click="openPalette()"
          >
            <span class="hidden sm:inline">{{ t('admin.backoffice.palette.open') }}</span>
            <!--
              The wrapper owns the responsive display class on purpose. `UKbd`'s
              own base class is `inline-flex`, and in Tailwind v4 two utilities
              in the same layer resolve by stylesheet order rather than by the
              order they appear in the attribute — so passing `hidden` down to
              the component would leave the keycap visible on phones, where
              there is no keyboard to press it with.
            -->
            <span
              v-if="hydrated"
              class="hidden sm:inline-flex"
            >
              <UKbd :value="paletteHint" />
            </span>
          </UButton>

          <UTooltip :text="t('admin.backoffice.shortcuts.title')">
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-question-mark-circle"
              :aria-label="t('admin.backoffice.shortcuts.title')"
              data-testid="backoffice-shortcuts-trigger"
              @click="isShortcutsOpen = true"
            />
          </UTooltip>

          <!--
            Role-derived chrome renders on the client only, and deliberately.

            Which tabs exist and which badge shows are both a function of the
            authenticated user, which arrives from a query. Server-side that
            query is often still in flight when the console renders, while the
            client gets the resolved user out of the payload before its first
            render — so the server would emit an anonymous console and the
            client would hydrate an admin one. The tab bar, the badge and every
            auto-generated component id after them then disagree, and Vue gives
            up on the subtree. Rendering these after mount makes both sides
            agree on "nothing yet", which is the only value they can both know.
          -->
          <ClientOnly>
            <UPopover v-if="hasWorkbenchTools" v-model:open="isConsoleToolsOpen">
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-heroicons-ellipsis-horizontal"
                :aria-label="t('admin.backoffice.users.console_tools')"
                :data-testid="isUsersWorkbench ? 'users-console-tools' : 'emails-console-tools'"
              />
              <template #content>
                <div class="space-y-3 p-3">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    icon="i-heroicons-chat-bubble-left-right"
                    :data-testid="isUsersWorkbench ? 'users-console-support' : 'emails-console-support'"
                    @click="openConsoleSupport"
                  >{{ t('support.launcher') }}</UButton>
                  <div v-if="isAdmin" class="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                    <p class="text-xs text-neutral-600 dark:text-neutral-300">{{ t('admin.backoffice.users.plan_test_tool') }}</p>
                    <ToolsPlanTierSwitcher />
                  </div>
                </div>
              </template>
            </UPopover>
            <span :class="hasWorkbenchTools ? 'hidden sm:inline-flex' : 'inline-flex'">
              <UBadge
                v-if="isAdmin"
                color="primary"
                variant="subtle"
                icon="i-heroicons-shield-check"
              >
                {{ t('admin.backoffice.role_admin') }}
              </UBadge>
              <UBadge
                v-else-if="isModerator"
                color="neutral"
                variant="subtle"
                icon="i-heroicons-shield-check"
              >
                {{ t('admin.backoffice.role_moderator') }}
              </UBadge>
            </span>
          </ClientOnly>
        </div>
      </div>

      <div class="border-b border-neutral-200 dark:border-neutral-800">
        <ClientOnly>
          <BackofficeTabs
            :tabs="visibleTabs"
            :label="t('admin.backoffice.nav_label')"
          />
          <!-- Holds the tab bar's height so the header does not jump on mount. -->
          <template #fallback>
            <div
              class="h-[41px]"
              aria-hidden="true"
            />
          </template>
        </ClientOnly>
      </div>
    </header>

    <NuxtErrorBoundary
      :key="route.path"
      @error="onTabError"
    >
      <!--
        The console renders on the client, deliberately and in full.

        Everything below is a function of the authenticated viewer: which rows
        they may see, which actions they may take, which tabs exist. Server-side
        that identity often has not resolved yet, so the server would emit one
        console and the client would hydrate a different one — and because Reka
        derives component ids from render order, a single extra popover on one
        side shifts every id after it and Vue abandons the subtree. The console
        sits behind auth, so there is nothing to cache and nothing to crawl:
        there is no server render worth having here, only one worth skipping.
      -->
      <ClientOnly>
        <NuxtPage />

        <template #fallback>
          <div
            class="space-y-4"
            aria-hidden="true"
          >
            <div class="h-24 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
            <div class="h-96 animate-pulse rounded-lg bg-neutral-100 dark:bg-neutral-900" />
          </div>
        </template>
      </ClientOnly>

      <template #error="{ error, clearError }">
        <div
          class="rounded-lg border border-rose-200 bg-rose-50 p-6 dark:border-rose-900 dark:bg-rose-950/30"
          role="alert"
        >
          <div class="flex items-start gap-3">
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="mt-0.5 size-5 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <div class="min-w-0 space-y-2">
              <h2 class="font-semibold text-rose-900 dark:text-rose-100">
                {{ t('admin.backoffice.page_error.title') }}
              </h2>
              <p class="text-sm text-rose-800 dark:text-rose-200">
                {{ t('admin.backoffice.page_error.description') }}
              </p>
              <p
                v-if="error && error.message"
                class="font-mono text-xs break-words text-rose-700/80 dark:text-rose-300/80"
                dir="ltr"
              >
                {{ error.message }}
              </p>
              <div class="flex flex-wrap gap-2 pt-1">
                <UButton
                  size="sm"
                  color="error"
                  variant="solid"
                  icon="i-heroicons-arrow-path"
                  @click="clearError()"
                >
                  {{ t('admin.backoffice.page_error.retry') }}
                </UButton>
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-heroicons-arrow-uturn-left"
                  @click="reloadPage()"
                >
                  {{ t('admin.backoffice.page_error.reload') }}
                </UButton>
              </div>
            </div>
          </div>
        </div>
      </template>
    </NuxtErrorBoundary>

    <BackofficeCommandPalette :tabs="visibleTabs" />
    <BackofficeShortcutsHelp v-model:open="isShortcutsOpen" />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import { useBackofficeAlertsSummary, useBackofficeCostsSummary } from '~/composables/query/useBackoffice.js'
import { badge as costsBadge } from '~/lib/backoffice/costs.js'
import { isEmailWorkbench, usesWorkbenchTools } from '~/lib/backoffice/workbench.js'
import '~/css/email-workbench.css'

definePageMeta({
  // The wrapper itself has no middleware: nested pages set their own
  // (`admin` for the global backoffice, `moderator` for the lookup
  // tool). This lets moderators land directly on `/admin/lookup` and
  // still see the navigation context, while the broader tabs remain
  // admin-only.
  layout: 'dashboard',
  // The console is dark-only. Forcing the color mode makes `useColorMode()`
  // report dark, so the analytics charts pick their dark palette; the saved
  // preference the rest of the app uses is left untouched.
  colorMode: 'dark',
})

// The class that actually themes the console goes on <body>, not <html>:
// plugins/force-light.client.ts strips `dark` off <html> to keep the rest of
// the app light. This is the same reason respondent dark mode themes <body>
// (see lib/forms/public-page.js). `dark` drives Nuxt UI and the `dark:`
// variants; `formy-admin-dark` flips the light-only chrome tokens around the
// console (css/tokens.css) without touching respondent dark forms. The
// wrapper stays mounted across every `/admin/**` tab, so the classes are set
// on arrival and removed on leaving.
useHead({
  bodyAttrs: {
    class: 'dark formy-admin-dark',
  },
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const isUsersWorkbench = computed(() => route.meta.adminUsersWorkbench === true)
const isEmailsWorkbench = computed(() => isEmailWorkbench(route))
const hasWorkbenchTools = computed(() => usesWorkbenchTools(route))
const { open: openSupport } = useSupport()
const isConsoleToolsOpen = ref(false)

function openConsoleSupport() {
  isConsoleToolsOpen.value = false
  nextTick(() => openSupport())
}

const { user: userQuery } = useAuth()
const { data: user } = userQuery()

const isAdmin = computed(() => Boolean(user.value?.admin))
const isModerator = computed(() => Boolean(user.value?.moderator))
const { dashboardCrumb, adminCrumb } = useBreadcrumbs()

/**
 * The alerts badge lives on the console wrapper, not on the alerts page.
 *
 * That is the whole point of it: automated abuse detection no longer blocks
 * anyone, so an unread alert is the only thing standing between an abuser and
 * an unnoticed one — and a count that is only visible once you have already
 * opened the tab tells you nothing you did not know. It polls from here so it
 * is right on every tab, and only for admins, who are the only role that can
 * reach the queue.
 */
const { data: alertsSummary } = useBackofficeAlertsSummary({
  enabled: isAdmin,
})
const openAlerts = computed(() => Number(alertsSummary.value?.unacknowledged || 0))

// Vendors that need a top-up or a look (/admin/costs), polled the same way:
// the count has to be visible from every tab, not only once you are on it.
const { data: costsSummary } = useBackofficeCostsSummary({
  enabled: isAdmin,
})
const costs = computed(() => costsBadge(costsSummary.value))

useOpnSeoMeta({
  title: t('admin.backoffice.title')
})

/**
 * A crash inside one tab used to take the whole console down (blank screen,
 * hard refresh to recover). The boundary keeps the header and tab bar alive and
 * offers an in-place retry; keying it by path means switching tabs clears a
 * previous failure instead of latching it.
 */
function onTabError(error) {
  // Surfaced by the boundary UI; logged so it still reaches Sentry/console.
  console.error('[admin] tab render failed', error)
}

function reloadPage() {
  if (import.meta.client) window.location.reload()
}

const allTabs = computed(() => [
  {
    to: '/admin',
    label: t('admin.backoffice.nav.overview'),
    icon: 'i-heroicons-chart-bar-square',
    // Index route: without this it stays highlighted on every child tab.
    exact: true,
    requires: 'admin',
  },
  {
    to: '/admin/analytics',
    label: t('admin.backoffice.nav.analytics'),
    icon: 'i-heroicons-presentation-chart-line',
    requires: 'admin',
  },
  {
    to: '/admin/users',
    label: t('admin.backoffice.nav.users'),
    icon: 'i-heroicons-users',
    requires: 'admin',
  },
  {
    to: '/admin/subscriptions',
    label: t('admin.backoffice.nav.subscriptions'),
    icon: 'i-heroicons-credit-card',
    requires: 'admin',
  },
  {
    to: '/admin/workspaces',
    label: t('admin.backoffice.nav.workspaces'),
    icon: 'i-heroicons-rectangle-stack',
    requires: 'admin',
  },
  {
    to: '/admin/forms',
    label: t('admin.backoffice.nav.forms'),
    icon: 'i-heroicons-document-text',
    requires: 'admin',
  },
  {
    to: '/admin/audit',
    label: t('admin.backoffice.nav.audit'),
    icon: 'i-heroicons-clipboard-document-list',
    requires: 'admin',
  },
  {
    to: '/admin/emails',
    label: t('admin.backoffice.nav.emails'),
    icon: 'i-heroicons-envelope',
    requires: 'admin',
  },
  {
    to: '/admin/whatsapp',
    label: t('admin.backoffice.whatsapp.nav'),
    icon: 'i-heroicons-chat-bubble-left-right',
    requires: 'admin',
  },
  {
    to: '/admin/alerts',
    label: t('admin.backoffice.nav.alerts'),
    icon: 'i-heroicons-bell-alert',
    requires: 'admin',
    // Capped so a runaway detector cannot widen the tab bar off-screen; the
    // page itself always shows the real number.
    badge: openAlerts.value > 99 ? '99+' : (openAlerts.value || null),
    badgeLabel: openAlerts.value
      ? t('admin.backoffice.abuse_alerts.nav_badge_label', { count: openAlerts.value }, openAlerts.value)
      : null,
  },
  {
    to: '/admin/costs',
    label: t('admin.backoffice.nav.costs'),
    icon: 'i-heroicons-banknotes',
    requires: 'admin',
    badge: costs.value.value,
    badgeColor: costs.value.color,
    badgeLabel: costs.value.value
      ? t('admin.backoffice.costs.nav_badge_label', { count: costsSummary.value?.attention || 0 }, costsSummary.value?.attention || 0)
      : null,
  },
  {
    to: '/admin/signing-service',
    label: t('admin.signing_service.nav'),
    icon: 'i-heroicons-shield-check',
    requires: 'admin',
  },
  {
    to: '/admin/studio-power',
    label: t('admin.backoffice.studio_power.nav'),
    icon: 'i-heroicons-power',
    requires: 'admin',
  },
  {
    to: '/admin/enterprise',
    label: t('admin.backoffice.nav.enterprise'),
    icon: 'i-heroicons-building-office-2',
    requires: 'admin',
  },
  {
    to: '/admin/partner-connections',
    label: 'חיבורי שותפים',
    icon: 'i-heroicons-link',
    requires: 'admin',
  },
  {
    to: '/admin/partners',
    label: t('admin.backoffice.nav.partners'),
    icon: 'i-heroicons-user-group',
    requires: 'admin',
  },
  {
    to: '/admin/discount-requests',
    label: t('admin.backoffice.nav.discount_requests'),
    icon: 'i-heroicons-academic-cap',
    requires: 'moderator',
  },
  {
    to: '/admin/lookup',
    label: t('admin.backoffice.nav.lookup'),
    icon: 'i-heroicons-magnifying-glass',
    requires: 'moderator',
  },
])

const visibleTabs = computed(() => allTabs.value.filter((tab) => {
  if (tab.requires === 'admin') return isAdmin.value
  if (tab.requires === 'moderator') return isModerator.value
  return true
}))

/**
 * הטפסים שלי › ניהול המערכת › <tab> [› <record>]
 *
 * The wrapper owns the trail because it is the only component that knows the
 * tab set. The record crumb on a drill-down such as `/admin/forms/{slug}` is
 * published by the child page (`useChildBreadcrumbs`), which is the only one
 * holding the loaded record's name — the wrapper would otherwise be reduced to
 * showing a slug.
 */
const childCrumbs = useChildBreadcrumbsState()

const activeTab = computed(() => visibleTabs.value.find((tab) => (
  tab.exact ? route.path === tab.to : route.path === tab.to || route.path.startsWith(`${tab.to}/`)
)))

const breadcrumbs = computed(() => {
  // A moderator only holds `/admin/lookup`; pointing them at the console root
  // would be a link that bounces off the admin middleware into a 403.
  const trail = [dashboardCrumb(), adminCrumb({ to: isAdmin.value ? { name: 'admin' } : undefined })]
  if (activeTab.value && activeTab.value.to !== '/admin') {
    trail.push({ label: activeTab.value.label, to: activeTab.value.to })
  }
  return [...trail, ...childCrumbs.value.items]
})

const isShortcutsOpen = ref(false)
const { open: openPalette } = useBackofficeCommandPalette()

// The modifier glyph depends on the operator's platform, which does not exist
// during SSR. Rendering it only after mount keeps the server and client markup
// identical instead of hydrating over a mismatched key cap.
const hydrated = ref(false)
onMounted(() => {
  hydrated.value = true
})

const paletteHint = computed(() => {
  if (!import.meta.client) return 'Ctrl K'
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '') ? 'Cmd K' : 'Ctrl K'
})

/**
 * Console-wide bindings. `/` and `r` act on whichever list tab is mounted by
 * targeting its declared action hooks, so a new tab inherits both shortcuts by
 * rendering `BackofficeListShell` rather than by registering anything.
 */
useBackofficeShortcuts({
  onPalette: openPalette,
  onHelp: () => {
    isShortcutsOpen.value = !isShortcutsOpen.value
  },
  navigate: (to) => {
    // Never navigate to a tab this role cannot see — that would bounce off the
    // middleware into a 403 instead of doing nothing.
    if (visibleTabs.value.some((tab) => tab.to === to)) router.push(to)
  },
  onFocusSearch: () => {
    const input = document.querySelector('[data-backoffice-action="search"] input')
    if (input) {
      input.focus()
      input.select?.()
    }
  },
  onRefresh: () => {
    document.querySelector('[data-backoffice-action="refresh"]')?.click()
  },
  // Suppress bindings while the palette or the cheatsheet owns the keyboard.
  isEnabled: () => !isShortcutsOpen.value,
})
</script>
