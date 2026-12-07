<template>
  <nav
    v-if="hasNavbar"
    id="primary-navigation"
    tabindex="-1"
    aria-label="ניווט ראשי"
    class="sticky top-0 z-40 border-b border-ink-100/80 bg-white/78 shadow-[0_10px_26px_rgba(15,23,42,0.06)] backdrop-blur-xl t-default"
  >
    <div class="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
      <div class="flex h-16 items-center justify-between">
        <div class="flex items-center gap-2">
          <NuxtLink
            :to="{ name: user ? 'home' : 'index' }"
            class="flex-shrink-0 font-semibold hover:no-underline flex items-center group"
            :aria-label="$t('app.name')"
          >
            <span
              class="flex h-8 w-8 items-center justify-center rounded-xl bg-white ring-1 ring-ink-100 shadow-sm t-default group-hover:scale-105"
            >
              <img
                src="/img/logo-96.png"
                alt=""
                aria-hidden="true"
                class="w-5 h-5"
                width="20"
                height="20"
              >
            </span>
            <span
              class="ms-2 text-sm font-semibold tracking-tight hidden sm:inline text-ink-900"
            >{{ $t('app.name') }}</span>
          </NuxtLink>
          <WorkspaceDropdown v-if="showPersonalizedNavbar">
            <template #default="{ workspace }">
              <button
                v-if="workspace"
                :class="navLinkClasses"
                class="ms-4 hidden sm:flex items-center"
              >
                <WorkspaceIcon :workspace="workspace" />
                <p
                  class="hidden md:block max-w-10 truncate text-sm ms-2 text-ink-700"
                >
                  {{ workspace.name }}
                </p>
              </button>
            </template>
          </WorkspaceDropdown>
        </div>
        <!-- From `md` this bar carries the menu and keeps one row, 4rem tall:
             the 36 marketing pages that pin their section nav at `top-16`, and
             the anchor scroll margin in css/app.css, rely on that height. The
             grouped menu needs a desktop's width, so from `md` to `lg` its
             "תפריט" button opens every group instead. -->
        <div
          class="hidden md:flex items-center gap-x-1 ms-auto"
        >
          <SiteNavSheet
            class="lg:hidden"
            id-prefix="site-nav-bar-sheet"
            :button-class="[navLinkClasses, 'gap-1.5']"
            show-label
            icon-class="h-4 w-4"
          />
          <NuxtLink
            v-if="user"
            :to="{ name: 'home' }"
            :class="navLinkClasses"
            class="hidden lg:block"
          >
            {{ $t('app.navbar.my_forms') }}
          </NuxtLink>
          <SiteNavMenu
            list-class="hidden items-center gap-x-1 lg:flex"
            :trigger-class="[navLinkClasses, 'gap-1']"
            :panel-align="showMobilePrimaryNav ? 'end' : 'start'"
          />
          <NuxtLink
            v-if="
              useFeatureFlag('billing.enabled') &&
                (user === null || (user && canUpgrade(workspace?.plan_tier))) &&
                $route.name !== 'pricing'
            "
            :to="{ name: 'pricing' }"
            :class="navLinkClasses"
          >
            <span
              v-if="user"
              class="text-primary"
            >{{ $t('app.navbar.upgrade') }}</span>
            <span v-else>{{ $t('app.navbar.pricing') }}</span>
          </NuxtLink>

          <button
            type="button"
            :class="navLinkClasses"
            @click="support.open()"
          >
            {{ $t('app.navbar.help') }}
          </button>
        </div>
        <div
          class="hidden md:block ps-5 border-ink-200 border-e h-6"
        />
        <div
          class="block"
        >
          <div class="flex items-center">
            <div class="ms-4 relative">
              <div class="relative inline-block text-start">
                <UserDropdown v-if="user">
                  <template #default="{ user }">
                    <button
                      id="dropdown-menu-button"
                      type="button"
                      :class="navLinkClasses"
                      class="flex items-center"
                      :aria-label="user.name"
                      dusk="nav-dropdown-button"
                    >
                      <!--
                        The name beside the avatar is `hidden sm:inline`, so on
                        a phone this button is a bare image. The avatar is
                        decorative — it repeats the name — so it is hidden from
                        assistive technology and the button carries the name.
                      -->
                      <img
                        :src="user.photo_url"
                        alt=""
                        aria-hidden="true"
                        class="rounded-full w-6 h-6"
                      >
                      <p class="ms-2 hidden sm:inline max-w-20 truncate">
                        {{ user.name }}
                      </p>
                    </button>
                  </template>
                </UserDropdown>
                <div
                  v-else
                  class="flex gap-2"
                >
                  <NuxtLink
                    v-if="$route.name !== 'login'"
                    :to="{ name: 'login' }"
                    :class="navLinkClasses"
                    active-class="text-neutral-800"
                  >
                    {{ $t('app.navbar.login') }}
                  </NuxtLink>

                  <TrackClick
                    class="flex items-center"
                    v-if="!isSelfHosted"
                    name="nav_create_form_click"
                  >
                    <UButton
                      :to="{ name: 'forms-create-guest' }"
                      variant="solid"
                      color="primary"
                      :trailing-icon="forwardIcon"
                      :label="$t('app.navbar.create_form')"
                    />
                  </TrackClick>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Mobile primary navigation. The desktop link group above is
           `hidden md:flex`, i.e. display:none in the viewport Google renders
           under mobile-first indexing and the only viewport most Israeli users
           get. This row is server-rendered on every indexable marketing route
           and is visible below `md`, so the hubs are reachable by a crawler and
           by a thumb, and its "תפריט" button opens the whole grouped menu
           (data/site-navigation.js). Deliberately CSS-toggled rather than
           JS-toggled: a `v-if` disclosure would drop the links out of the SSR
           HTML. -->
      <!-- h-10, border included: css/app.css adds it to --site-navbar-height
           below `md`, so the section navs that stick under the navbar clear
           it. Change the two together. -->
      <div
        v-if="showMobilePrimaryNav"
        class="md:hidden -mx-4 flex h-10 items-center border-t border-ink-100/70 px-4 sm:-mx-6 sm:px-6"
      >
        <div class="flex w-full min-w-0 items-center gap-x-1">
          <SiteNavSheet
            show-label
            class="shrink-0"
            icon-class="h-4 w-4"
            :button-class="mobileMenuButtonClasses"
          />
          <ul class="navbar-mobile-links flex min-w-0 items-center gap-x-1 overflow-x-auto py-1">
            <li
              v-for="link in mobilePrimaryLinks"
              :key="link.to"
              class="shrink-0"
            >
              <NuxtLink
                :to="link.to"
                class="inline-flex items-center whitespace-nowrap rounded-lg px-2.5 py-1 text-[13px] font-medium text-ink-600 t-fast hover:no-underline hover:bg-white hover:text-ink-900"
              >
                {{ link.label }}
              </NuxtLink>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </nav>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from '#imports'

import WorkspaceDropdown from '../dashboard/WorkspaceDropdown.vue'
import WorkspaceIcon from '~/components/workspaces/WorkspaceIcon.vue'
import UserDropdown from '../dashboard/UserDropdown.vue'

import { useFeatureFlag } from '~/composables/useFeatureFlag'
import TrackClick from '~/components/global/TrackClick.vue'
import SiteNavMenu from '~/components/global/SiteNavMenu.vue'
import SiteNavSheet from '~/components/global/SiteNavSheet.vue'
import { pathIsIndexableMarketingRoute } from '~/lib/seo/indexability-contract.js'


// Stores & composables
const { current: workspace } = useCurrentWorkspace()
const { canUpgrade } = usePlanMatrix()
const { forwardIcon } = useAppDirection()

const { data: queriedUser } = useAuth().user()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const marketingAuthReady = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const hasMounted = ref(false)
onMounted(() => { hasMounted.value = true })
const isIframe = useIsIframe()
const isSelfHosted = useFeatureFlagRef('self_hosted')
const route = useRoute()

// Get current form for forms-slug routes
const isFormSlugRoute = computed(() => route.name && route.name.startsWith('forms-slug'))
const formSlug = computed(() => isFormSlugRoute.value ? route.params.slug : null)
const { data: form } = useForms().detail(formSlug.value, {
  usePrivate: true,
  enabled: computed(() => !!formSlug.value)
})

// Constants / classes
const navLinkClasses =
  'relative inline-flex items-center justify-center rounded-lg border border-transparent px-3 py-1.5 text-sm font-medium text-ink-600 t-fast hover:no-underline hover:bg-white hover:text-ink-900 hover:border-ink-200 hover:shadow-xs focus-visible:border-brand-200 focus-visible:bg-brand-50/70 w-full md:w-auto text-center md:text-start'

// The row's "תפריט" button: the same size and weight as the row's links, so it
// reads as the first item of the row rather than as a second header.
const mobileMenuButtonClasses =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-ink-200/80 bg-white px-2.5 py-1 text-[13px] font-semibold text-ink-700 t-fast hover:border-ink-300 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'

// The commercial hubs that carry Formy's search demand. Every target is an
// indexable URL in the production sitemap. The blog is "בלוג" since /guides
// took "מדריכי תהליך" (plan item #29); the full menu sits behind "תפריט".
const mobilePrimaryLinks = [
  { to: '/features', label: 'יכולות' },
  { to: '/templates', label: 'תבניות' },
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית' },
  { to: '/templates/israeli-government-forms', label: 'טפסים ממשלתיים' },
  { to: '/tools', label: 'כלים' },
  { to: '/blog', label: 'בלוג' },
  { to: '/pricing', label: 'מחירים' },
]

// Computed values
const support = useSupport()

// Marketing surfaces only — the dashboard, editor and auth screens keep the
// single-row navbar. Depends only on the path, so SSR and hydration agree.
const showMobilePrimaryNav = computed(() => pathIsIndexableMarketingRoute(route.path))

const showPersonalizedNavbar = computed(() => !showMobilePrimaryNav.value || marketingAuthReady.value)
const user = computed(() => {
  if (!showMobilePrimaryNav.value || isLocalActorMode.value) return queriedUser.value
  // Cached public HTML needs one guest sentinel; restore nullish guest branches after mount.
  if (!hasMounted.value) return undefined
  return marketingAuthReady.value || queriedUser.value == null ? queriedUser.value : undefined
})

const hasNavbar = computed(() => {
  if (isIframe.value) return false

  if (route.name && route.name === 'forms-slug') {
    if (form.value || import.meta.server) {
      return false
    }
    // Form not found/404 case - show the navbar
    return true
  }
  return true
})

</script>

<style scoped>
.navbar-mobile-links {
  scrollbar-width: none;
}

.navbar-mobile-links::-webkit-scrollbar {
  display: none;
}
</style>
