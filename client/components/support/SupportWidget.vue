<template>
  <!-- Hebrew and right to left on every page, the English developer docs included. -->
  <div
    v-if="!excluded"
    data-testid="support-widget"
    lang="he"
    dir="rtl"
  >
    <Teleport :to="supportTarget" :disabled="!docked" defer>
      <UButton
        v-if="showLauncher && !launcherHidden && !launcherSuppressed && !state.open"
        id="support-launcher"
        color="neutral"
        variant="outline"
        icon="i-heroicons-chat-bubble-left-right"
        class="z-40 min-h-11 border border-ink-200 bg-white text-ink-800 hover:bg-ink-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800 focus-visible:ring-2 focus-visible:ring-brand-500"
        :class="docked
          ? 'size-11 justify-center rounded-lg p-0'
          : [launcherCompact ? 'fixed end-4 min-h-[44px] min-w-[44px] justify-center rounded-full p-2 shadow-md' : 'fixed end-4 rounded-full px-4 shadow-md', { 'max-sm:hidden': consentHeight > 0 || aiReferralHeight > 0 }]"
        :square="!docked && launcherCompact"
        :style="docked ? {} : { bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))', transform: launcherLift }"
        :aria-label="t('support.launcher')"
        aria-haspopup="dialog"
        :data-compact="!docked && launcherCompact ? '' : undefined"
        @click="open()"
      >
        <!-- Its name is aria-label's either way; with little room it is its icon alone -->
        <template v-if="!docked && !launcherCompact">
          <span class="sm:hidden">{{ t('support.launcher_short') }}</span>
          <span class="hidden sm:inline">{{ t('support.launcher') }}</span>
        </template>
      </UButton>
    </Teleport>
    <SupportContactModal />
  </div>
</template>

<script setup>
import { useWindowSize } from '@vueuse/core'
import { initialSupportState, isSupportExcludedRoute, isSupportLauncherHiddenRoute } from '~/lib/support.js'
import { useTemplateWorkspaceDock } from '~/composables/components/useTemplateWorkspaceDock'

defineProps({
  showLauncher: { type: Boolean, default: true },
})

const { t } = useI18n()
const route = useRoute()
const { docked, supportTarget } = useTemplateWorkspaceDock(route)
const isIframe = useIsIframe()
const { user } = useCurrentActor()
const { state, open } = useSupport()
// Lifted above the cookie banner so it never hides under it. On a phone the
// banner fills much of the screen, so lifting it put the launcher on top of
// the page's own buttons (the unsubscribe page's "undo", a form's submit).
// Until the visitor makes a choice it stays out of the way on small screens.
const consentHeight = useState('cookie-consent-height', () => 0)
// The AI-referral strip sits above the consent banner; the launcher clears both.
const aiReferralHeight = useState('ai-referral-height', () => 0)
// A page's pinned bottom action (the template page's sticky CTA on phones)
// reports its height, safe area included, so the launcher floats above it.
const bottomBarHeight = useState('template-sticky-cta-height', () => 0)
// The launcher rests 1rem above the safe area and is lifted with a transform.
// Moving a fixed element by changing `bottom` is a layout shift (CLS) every
// time the sticky bar comes or goes; a transform is not, and the button's
// `t-fast` transition glides it instead of jumping.
const launcherLift = computed(() => {
  const above = consentHeight.value + aiReferralHeight.value
  // The bar's height already includes the safe area, so it replaces the inset.
  return bottomBarHeight.value > 0
    ? `translateY(calc(env(safe-area-inset-bottom, 0px) - ${above + bottomBarHeight.value}px))`
    : `translateY(${-above}px)`
})
// With little room the launcher is its icon alone, a target of at least 44px that large text does
// not double: text at 150% or more (175×88px at 200% on a phone, with its words), or a short screen.
const launcherCompact = ref(false)
const { width: viewportWidth, height: viewportHeight } = useWindowSize()
function measureLauncherRoom() {
  if (!import.meta.client) return
  const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  launcherCompact.value = rootPx >= 24 || window.innerHeight < 480
}
onMounted(measureLauncherRoom)
watch([viewportWidth, viewportHeight], measureLauncherRoom)
const excluded = computed(() => isIframe || isSupportExcludedRoute(route))
const launcherHidden = computed(() => isSupportLauncherHiddenRoute(route))
// A page can keep the launcher off something it is showing while that is on
// screen (the plan cards behind the launcher's corner, a lifted proposal page);
// it comes back once that leaves the screen.
const launcherSuppressed = useState('support-launcher-suppressed', () => false)

watch(excluded, (value) => {
  if (value) state.value.open = false
}, { immediate: true })

// A draft belongs to the current browser actor, not the next account using it.
watch(() => user.value?.id, (id, previousId) => {
  if (previousId != null && id !== previousId) state.value = initialSupportState()
})
</script>
