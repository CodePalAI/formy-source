<template>
  <UModal
    v-model:open="isOpen"
    :ui="{
      content: 'max-w-5xl h-[82vh] overflow-hidden p-0',
    }"
    :title="modalTitle"
    :dismissible="!guard"
    :content="{
      id: contentId,
      onPointerDownOutside: onPointerDownOutside
    }"
  >
    <template #content>
      <div
        class="flex h-full flex-col overflow-hidden rounded-2xl sm:flex-row"
        :class="{ 'settings-modal-nudge': nudging }"
        @animationend="stopNudge"
      >
        <!-- Left Sidebar -->
        <aside class="flex flex-col border-b border-ink-100/80 bg-surface-sunken/75 sm:w-56 sm:shrink-0 sm:border-e sm:border-b-0">
          <!-- Navigation Menu -->
          <nav class="relative p-2.5 pt-2.5 sm:flex-1 sm:overflow-y-auto sm:pt-4">
            <slot name="nav-top" />
            <div class="relative">
              <!-- Previous (start-side) arrow: scrolls to start of nav -->
              <VTransition name="fade">
                <UButton
                  v-if="showLeftArrow"
                  variant="ghost"
                  color="neutral"
                  :icon="isRtl ? 'i-heroicons-chevron-right' : 'i-heroicons-chevron-left'"
                  aria-label="גלילה לתחילת ניווט ההגדרות"
                  class="absolute -start-px top-0 z-10 h-full min-w-11 bg-surface-sunken"
                  :ui="{ rounded: 'rounded-none', padding: { sm: 'px-4' } }"
                  @click="scrollNav(-1)"
                />
              </VTransition>

              <NavigationList
                ref="navContainer"
                :items="registeredPages.map(page => ({ ...createNavItem(page), id: page.id }))"
                :tracking-enabled="false"
                button-class="justify-start whitespace-nowrap !w-auto sm:!w-full"
                list-class="flex flex-row space-x-1 overflow-x-auto scroll-px-11 sm:flex-col sm:space-y-1 sm:space-x-0"
                @item-click="(item) => requestActiveItem(item.id)"
              />

              <!-- Next (end-side) arrow: scrolls to end of nav -->
              <VTransition name="fade">
                <UButton
                  v-if="showRightArrow"
                  variant="ghost"
                  color="neutral"
                  :icon="isRtl ? 'i-heroicons-chevron-left' : 'i-heroicons-chevron-right'"
                  aria-label="גלילה לסוף ניווט ההגדרות"
                  class="absolute -end-px top-0 z-10 h-full min-w-11 bg-surface-sunken"
                  :ui="{ rounded: 'rounded-none', padding: { sm: 'px-4' } }"
                  @click="scrollNav(1)"
                />
              </VTransition>
            </div>
          </nav>
        </aside>

        <!-- Main Content -->
        <div class="relative flex flex-1 flex-col overflow-hidden bg-white/88 admin-dark:bg-neutral-900">
          <header class="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-ink-100 px-5 sm:px-7">
            <h2 class="truncate text-base font-semibold text-ink-900">{{ modalTitle }}</h2>
            <div class="flex shrink-0 items-center gap-1">
              <UButton
                color="neutral"
                variant="ghost"
                icon="i-heroicons-chat-bubble-left-right"
                :aria-label="t('support.launcher')"
                :title="t('support.launcher')"
                class="h-11 w-11 justify-center px-0"
                data-testid="settings-support"
                @click="support.open()"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-heroicons-x-mark"
                :aria-label="t('common.close')"
                class="h-11 w-11 shrink-0 justify-center px-0"
                @click="requestClose"
              />
            </div>
          </header>

          <!-- Content Body -->
          <div class="flex-1 overflow-y-auto">
            <div class="p-6 sm:p-7">
              <!-- Modal pages will register themselves and render here -->
              <slot />

              <!-- Default content if no pages registered -->
              <div v-if="registeredPages.length === 0" class="surface-panel-soft py-12 text-center rounded-2xl border border-ink-100/90">
                <UIcon
                  name="i-heroicons-cog-6-tooth"
                  class="mx-auto mb-4 h-12 w-12 text-ink-400"
                />
                <h3 class="mb-2 text-lg font-medium text-ink-900">
                  בחרו הגדרה
                </h3>
                <p class="text-ink-500">
                  בחרו אפשרות בסרגל הצד כדי להגדיר את ההעדפות שלכם.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { useScroll, useResizeObserver, usePreferredReducedMotion } from '@vueuse/core'
import { nextTick, ref, computed, watch, provide } from 'vue'
import VTransition from '@/components/global/transitions/VTransition.vue'
import NavigationList from '~/components/global/NavigationList.vue'

const emit = defineEmits(['close', 'item-changed', 'update:activeTab'])

const { isRtl } = useAppDirection()
const { t } = useI18n()
const support = useSupport()

// Registered pages for auto-registration
const registeredPages = ref([])

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  activeTab: {
    type: String,
    default: null
  },
  /**
   * Optional async veto on leaving the current tab.
   *
   * Called as `guard(fromId, toId)` — `toId` is `null` when the modal is being
   * closed rather than navigated. Resolving false cancels the navigation and
   * leaves the user where they are; the guard owns whatever UI explains why.
   * When supplied it also turns off the modal's own dismiss handling, since an
   * Escape that slipped past the guard would strand a half-saved tab.
   */
  guard: {
    type: Function,
    default: null
  }
})

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('close', value)
})

// Get first item ID from menu sections
function getFirstItemId() {
  if (registeredPages.value.length > 0) {
    return registeredPages.value[0].id
  }
  return null
}

// Reactive reference for the currently active tab
const activeTabRef = ref(props.activeTab)
const modalTitle = computed(() => (
  registeredPages.value.find(page => page.id === activeTabRef.value)?.label
  || t('editor.settings_button')
))

// --- Responsive Nav Scrolling ---
const navContainer = ref(null)

// Get the actual DOM element from the NavigationList component
const navElement = computed(() => navContainer.value?.$el)

const { x: scrollX } = useScroll(navElement)
const preferredReducedMotion = usePreferredReducedMotion()
const contentWidth = ref(0)
const containerWidth = ref(0)

// RTL scrollLeft is negative away from the start edge.
const navScrollOffset = computed(() => Math.max(0, isRtl.value ? -scrollX.value : scrollX.value))
const showLeftArrow = computed(() => navScrollOffset.value > 1)
const showRightArrow = computed(() => {
  if (containerWidth.value === 0 || contentWidth.value === 0) return false
  return navScrollOffset.value < contentWidth.value - containerWidth.value - 1
})

// Update dimensions from the element
function updateNavDimensions() {
  const el = navElement.value
  if (el) {
    containerWidth.value = el.clientWidth
    contentWidth.value = el.scrollWidth
  }
}

// Labels can resize without changing the scroll viewport (for example when
// webfonts load), so observing only the viewport leaves scrollWidth stale.
const navResizeTargets = computed(() => {
  const el = navElement.value
  if (!el) return []
  return [el, ...registeredPages.value.map((_, index) => el.children[index]).filter(Boolean)]
})

useResizeObserver(navResizeTargets, (entries) => {
  updateNavDimensions()
  // Fires once the nav actually has dimensions, which is the earliest point
  // the scroll below can do anything.
  if (entries.some(entry => entry.target === navElement.value)) {
    scrollActiveNavIntoView()
  }
})

function scrollNav(direction) {
  const el = navElement.value
  if (el) {
    updateNavDimensions()
    // Scroll by 80% of the container's width for a better user experience
    const scrollAmount = containerWidth.value * 0.8 * direction * (isRtl.value ? -1 : 1)
    el.scrollBy({
      left: scrollAmount,
      behavior: preferredReducedMotion.value === 'reduce' ? 'auto' : 'smooth',
    })
  }
}

// On mobile the nav is a horizontal scroller, so a deep link such as
// `?user-settings=billing` (every upgrade CTA uses one) can land on a tab that
// sits past the edge with nothing indicating which tab is active.
// `scrollIntoView` is used rather than manual scrollLeft maths because it is
// direction-aware, and RTL scrollLeft semantics differ between engines.
// `block: 'nearest'` keeps this a no-op vertically so ancestors never move.
//
// Guarded on the item already being fully visible so it is idempotent: the
// modal lays out over several frames, so this is called from a few places
// (open, prop change, page registration, resize) and must not fight a user
// who has scrolled the nav themselves.
function scrollActiveNavIntoView() {
  const el = navElement.value
  if (!el) return
  const index = registeredPages.value.findIndex(page => page.id === activeTabRef.value)
  if (index < 0) return
  const target = el.children?.[index]
  if (typeof target?.scrollIntoView !== 'function') return

  const navRect = el.getBoundingClientRect()
  const itemRect = target.getBoundingClientRect()
  // The scroll arrows sit over the strip's edges, so a tab flush with an edge
  // is still hidden. The strip's scroll padding (`scroll-px-11`, the arrows'
  // width) keeps `scrollIntoView` clear of them; the check honours it too.
  const scrollsSideways = el.scrollWidth > el.clientWidth + 1
  const inset = scrollsSideways ? (parseFloat(getComputedStyle(el).scrollPaddingInlineStart) || 0) : 0
  const fullyVisible = itemRect.left >= navRect.left + inset - 1
    && itemRect.right <= navRect.right - inset + 1
    && itemRect.top >= navRect.top - 1
    && itemRect.bottom <= navRect.bottom + 1
  if (fullyVisible) return

  target.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}

// The modal's content mounts and animates over several frames, so a single
// nextTick can run while the nav still has no scrollable overflow, making the
// scroll a silent no-op. Re-assert on the next frames until it sticks.
function ensureActiveNavVisible() {
  scrollActiveNavIntoView()
  requestAnimationFrame(() => {
    scrollActiveNavIntoView()
    setTimeout(scrollActiveNavIntoView, 150)
  })
}

// Keep local ref in sync with incoming prop
watch(() => props.activeTab, (newVal) => {
  activeTabRef.value = newVal
  nextTick(() => ensureActiveNavVisible())
})

// Default button configuration
const defaultButtonProps = {
  variant: 'ghost',
  activeVariant: 'soft', 
  color: 'neutral',
  block: true,
}

// Helper function to apply defaults to navigation items
const createNavItem = (item) => {
  const baseItem = {
    ...defaultButtonProps,
    label: item.label,
    icon: item.icon,
    active: activeTabRef.value === item.id
  }
  
  // Add custom classes to darken ghost/soft variants for better visibility on neutral-50 background
  const customClasses = ['group', 'min-h-11']
  
  // For ghost variant (default), darken hover state
  if (baseItem.variant === 'ghost' && baseItem.color === 'neutral') {
    customClasses.push('hover:bg-white/90 hover:shadow-xs admin-dark:hover:bg-neutral-900 admin-dark:hover:shadow-none')
    baseItem.ui = {
      leadingIcon: 'text-ink-400 group-hover:text-brand-600 admin-dark:group-hover:text-brand-300'
    }
  }
  
  // For soft variant (active state), darken background
  if (baseItem.active && baseItem.activeVariant === 'soft' && baseItem.color === 'neutral') {
    customClasses.push('bg-white text-brand-700 border border-ink-200/90 shadow-xs admin-dark:bg-neutral-800 admin-dark:text-white admin-dark:border-neutral-700 admin-dark:shadow-none')
  }
  
  return {
    ...baseItem,
    class: customClasses.length > 0 ? customClasses.join(' ') : undefined
  }
}

// Set active item
const setActiveItem = (itemId) => {
  activeTabRef.value = itemId
  emit('item-changed', itemId)
  emit('update:activeTab', itemId)
}

// Guarded entry points. Every user-initiated navigation goes through these so
// the guard sees each one exactly once; `setActiveItem` stays unguarded for the
// internal bookkeeping calls (registration, fallback) that are not the user
// leaving a tab.
const runGuard = (toId) => {
  if (!props.guard) return Promise.resolve(true)
  return Promise.resolve(props.guard(activeTabRef.value, toId))
    .then(allowed => allowed !== false)
    .catch(() => true)
}

/**
 * Shakes the dialog when the guard refuses to let go of the current tab.
 *
 * Being silently ignored reads as a broken dialog, so a refusal has to be felt
 * as well as explained. The class is dropped on animation end rather than a
 * timer so a second refusal can replay it immediately.
 */
const nudging = ref(false)
const playNudge = () => {
  if (!import.meta.client) return
  nudging.value = false
  nextTick(() => { nudging.value = true })
}
const stopNudge = () => { nudging.value = false }

/**
 * Clicking the backdrop is a close request like any other.
 *
 * Guarded modals turn off the dialog's own dismiss handling (`dismissible`),
 * because a stray Escape or backdrop click must not strand a half-saved tab.
 * That would otherwise make the backdrop inert, so the click is caught here
 * and routed through the same guard the X button uses.
 */
const onPointerDownOutside = (event) => {
  // Crisp's launcher and chat window render outside the modal; clicking them
  // is not a request to close the settings.
  if (event.target?.closest?.('.crisp-client')) {
    event.preventDefault()
    return
  }
  if (!props.guard) return
  event.preventDefault()
  requestClose()
}

const requestActiveItem = (itemId) => {
  if (itemId === activeTabRef.value) return
  runGuard(itemId).then((allowed) => {
    if (allowed) setActiveItem(itemId)
    else playNudge()
  })
}

const requestClose = () => {
  runGuard(null).then((allowed) => {
    if (allowed) isOpen.value = false
    else playNudge()
  })
}

// Whether these settings are the dialog in front, and not one opened over
// them (a question before publishing, the plan dialog).
const contentId = useId()
const isInFront = () => {
  const dialogs = globalThis.document?.querySelectorAll('[role="dialog"][data-state="open"]') || []
  return dialogs[dialogs.length - 1]?.id === contentId
}

defineExpose({ requestClose, playNudge, isInFront })

// Reset to default item only when modal opens
watch(isOpen, (newValue) => {
  if (newValue) {
    // Use nextTick to allow child pages to register themselves first, fixing the race condition.
    nextTick(() => {
      const isValidPropTab = props.activeTab && registeredPages.value.some(p => p.id === props.activeTab)

      if (isValidPropTab) {
        // If the prop provides a valid tab, use it.
        activeTabRef.value = props.activeTab
      } else {
        // Otherwise, fallback to the first item if the current selection is invalid.
        const isCurrentTabValid = registeredPages.value.some(p => p.id === activeTabRef.value)
        if (!isCurrentTabValid) {
          activeTabRef.value = getFirstItemId()
        }
      }
      
      // Initialize nav dimensions after modal content is rendered
      // This ensures the right arrow is visible on mobile when there are more items
      nextTick(() => {
        updateNavDimensions()
        ensureActiveNavVisible()
      })
    })
  }
})

// Ensure activeTabRef stays in sync with registered pages
watch(registeredPages, () => {
  // If prop specifies a valid tab and it's not already active, set it
  if (props.activeTab && props.activeTab !== activeTabRef.value && registeredPages.value.some(p => p.id === props.activeTab)) {
    activeTabRef.value = props.activeTab
  } else if (!registeredPages.value.some(p => p.id === activeTabRef.value)) {
    // If current active item has been removed, fall back to first available
    activeTabRef.value = getFirstItemId()
  }

  // Update nav dimensions when pages are registered/unregistered
  // This ensures scroll indicators are accurate
  nextTick(() => {
    updateNavDimensions()
    ensureActiveNavVisible()
  })
}, { deep: true })

// Registration functions for modal pages
function registerModalPage(id, label, icon) {
  const existingIndex = registeredPages.value.findIndex(page => page.id === id)
  if (existingIndex !== -1) {
    registeredPages.value[existingIndex] = { id, label, icon }
  } else {
    registeredPages.value.push({ id, label, icon })
    if (registeredPages.value.length === 1) {
      activeTabRef.value = id
    }
  }
}

function unregisterModalPage(id) {
  const index = registeredPages.value.findIndex(page => page.id === id)
  if (index !== -1) {
    registeredPages.value.splice(index, 1)
    // If the page being removed was the active one, select a new one.
    if (activeTabRef.value === id) {
      if (registeredPages.value.length > 0) {
        setActiveItem(registeredPages.value[0].id)
      } else {
        activeTabRef.value = null
      }
    }
  }
}

// Provide functions for child components (after they're defined)
provide('activeModalItem', activeTabRef)
provide('registerModalPage', registerModalPage)
provide('unregisterModalPage', unregisterModalPage)
</script>

<style scoped>
/* Hide scrollbar for Chrome, Safari and Opera */
ul::-webkit-scrollbar {
  display: none;
}
/*
 * Refusal made physical: a short horizontal shake, small enough to read as
 * "not that way" rather than as an error state. Motion is the whole point, so
 * users who have asked for less of it get a single static beat instead.
 */
.settings-modal-nudge {
  animation: settings-modal-nudge 260ms ease-in-out;
}

@keyframes settings-modal-nudge {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-7px); }
  40% { transform: translateX(6px); }
  60% { transform: translateX(-4px); }
  80% { transform: translateX(2px); }
}

@media (prefers-reduced-motion: reduce) {
  .settings-modal-nudge {
    animation: settings-modal-nudge-reduced 260ms steps(1, end);
  }

  @keyframes settings-modal-nudge-reduced {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.72; }
  }
}
</style>
