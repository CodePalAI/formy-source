<template>
  <!-- Moving the existing sidebar preserves slot-owned workspace/modal drafts. -->
  <Teleport
    :to="mobileContent || 'body'"
    :disabled="!isMobileMenuOpen || !mobileContent"
  >
    <aside
      ref="sidebarElement"
      v-bind="$attrs"
      :class="[
        surface,
        'border-ink-200/70 flex flex-col t-default',
        isMobileMenuOpen
          ? 'fixed inset-0'
          : 'sticky top-0 z-[60] w-full h-16 overflow-hidden sm:flex sm:fixed sm:top-0 sm:h-full sm:w-64 sm:start-0 sm:border-e',
      ]"
    >
      <div
        class="h-16 shrink-0 border-b border-ink-100/70 px-2 py-2"
        :class="{ 'sm:hidden': !hasHeaderContent }"
      >
        <div class="flex h-full items-center justify-between gap-1 w-full">
          <slot name="header" :isMobileMenuOpen="isMobileMenuOpen" />

          <div v-if="hasMobileHeaderContent" class="grow">
            <slot name="mobile-header" :isMobileMenuOpen="isMobileMenuOpen" />
          </div>

          <div ref="menuToggle" class="sm:hidden">
            <UButton
              type="button"
              square
              size="xl"
              class="hover:bg-white/80 dark:hover:bg-neutral-800"
              :icon="isMobileMenuOpen ? 'i-heroicons-x-mark' : 'i-heroicons-bars-3'"
              variant="ghost"
              color="neutral"
              :aria-label="isMobileMenuOpen ? $t('common.close') : $t('dashboard.sidebar.toggle_menu_aria')"
              :aria-expanded="isMobileMenuOpen"
              :aria-controls="resolvedNavigationId"
              @click="toggleMenu"
            />
          </div>
        </div>
      </div>

      <nav
        :id="resolvedNavigationId"
        ref="navigationElement"
        tabindex="-1"
        :aria-label="$t('accessibility.primary_navigation')"
        class="scrollbar-slim flex flex-1 flex-col overflow-y-auto overscroll-contain px-2.5 py-3"
        :class="{ 'hidden': !isMobileMenuOpen, 'sm:flex': true }"
      >
        <slot name="navigation" :isMobileMenuOpen="isMobileMenuOpen" />
      </nav>

      <div
        v-if="hasFooterTopContent || hasFooterContent"
        class="shrink-0 border-t border-ink-100/70 p-2.5"
        :class="{ 'hidden': !isMobileMenuOpen, 'sm:block': true }"
      >
        <div v-if="hasFooterTopContent" :class="{ 'mb-2.5': hasFooterContent }">
          <slot name="footer-top" :isMobileMenuOpen="isMobileMenuOpen" />
        </div>

        <slot name="footer" :isMobileMenuOpen="isMobileMenuOpen" />
      </div>
    </aside>
  </Teleport>

  <UModal
    v-model:open="isMobileMenuOpen"
    fullscreen
    :transition="false"
    :close="false"
    :title="$t('accessibility.primary_navigation')"
    :content="{
      dir: direction,
      'aria-describedby': undefined,
      onOpenAutoFocus: focusMenu,
      onCloseAutoFocus: restoreMenuFocus,
    }"
    :ui="{ content: 'p-0' }"
  >
    <template #content>
      <div :ref="setMobileContent" class="h-full" />
    </template>
  </UModal>
</template>

<script setup>
import { useMediaQuery } from '@vueuse/core'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  navigationId: { type: String, default: null },
  // Sidebar background surface utility. Defaults to the translucent glass used
  // by the form editor; the app dashboard passes a solid neutral so the shell
  // reads as a calm "second layer" rather than decorative glass.
  surface: {
    type: String,
    default: 'surface-glass',
  },
})

const slots = useSlots()
const { direction } = useAppDirection()
const instanceId = useId()
const resolvedNavigationId = computed(() => props.navigationId || `sidebar-navigation-${instanceId}`)
const isDesktop = useMediaQuery('(min-width: 640px)')
const isMobileMenuOpen = ref(false)
const sidebarElement = ref(null)
const navigationElement = ref(null)
const menuToggle = ref(null)
const mobileContent = ref(null)
let previousFocus = null

// Check if header slot has content
const hasHeaderContent = computed(() => {
  return !!(slots.header && slots.header().length > 0)
})

const hasMobileHeaderContent = computed(() => {
  return !!(slots['mobile-header'] && slots['mobile-header']().length > 0)
})

const hasFooterTopContent = computed(() => {
  return !!(slots['footer-top'] && slots['footer-top']().length > 0)
})

const hasFooterContent = computed(() => {
  return !!(slots.footer && slots.footer().length > 0)
})

watch(isDesktop, (desktop) => {
  if (desktop) isMobileMenuOpen.value = false
})

watch(isMobileMenuOpen, (open) => {
  if (open && import.meta.client) {
    previousFocus = document.activeElement === document.body ? null : document.activeElement
  }
}, { flush: 'sync' })

watch(isMobileMenuOpen, (open, _previous, onCleanup) => {
  if (!open || !import.meta.client) return
  const main = document.getElementById('main')
  if (!main) return

  // Reka preserves live regions and their ancestors, including focusable panels.
  const wasInert = main.inert
  const previousAriaHidden = main.getAttribute('aria-hidden')
  main.inert = true
  main.setAttribute('aria-hidden', 'true')
  onCleanup(() => {
    main.inert = wasInert
    if (previousAriaHidden === null) main.removeAttribute('aria-hidden')
    else main.setAttribute('aria-hidden', previousAriaHidden)
  })
}, { flush: 'post' })

function setMobileContent(element) {
  // Function refs run during mounting, before Reka isolates the dialog tree.
  mobileContent.value = element
}

function toggleMenu() {
  isMobileMenuOpen.value = !isMobileMenuOpen.value
  if (isMobileMenuOpen.value) previousFocus = menuToggle.value?.querySelector('button')
}

function focusMenu(event) {
  event.preventDefault()
  nextTick(() => {
    if (isMobileMenuOpen.value) menuToggle.value?.querySelector('button')?.focus({ preventScroll: true })
  })
}

function restoreMenuFocus(event) {
  event.preventDefault()
  nextTick(() => {
    // A navigation action may have opened another dialog or focused the new page.
    const activeElement = document.activeElement
    if (activeElement !== document.body && !sidebarElement.value?.contains(activeElement)) return

    const fallback = isDesktop.value ? navigationElement.value : menuToggle.value?.querySelector('button')
    const target = previousFocus?.isConnected && previousFocus.getClientRects().length
      ? previousFocus
      : fallback
    target?.focus({ preventScroll: true })
  })
}

// Expose the mobile menu state to parent components
defineExpose({
  isMobileMenuOpen
})
</script> 