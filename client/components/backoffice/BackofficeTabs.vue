<template>
  <nav
    ref="navEl"
    class="backoffice-tabs relative -mx-1 flex items-stretch gap-1 overflow-x-auto px-1"
    :aria-label="label"
    @keydown="onKeydown"
  >
    <NuxtLink
      v-for="(tab, index) in tabs"
      :key="tab.to"
      :ref="(el) => registerTab(el, index)"
      :to="tab.to"
      :tabindex="index === focusIndex ? 0 : -1"
      :aria-current="index === activeIndex ? 'page' : undefined"
      :aria-label="tab.badgeLabel || undefined"
      :title="tab.title || undefined"
      :data-testid="tab.testId"
      class="group relative flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      :class="index === activeIndex
        ? 'border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300'
        : 'border-transparent text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:text-neutral-100'"
      @focus="focusIndex = index"
    >
      <UIcon
        :name="tab.icon"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      <span :class="tab.labelClass">{{ tab.label }}</span>
      <!--
        A count, not a dot: "there is something waiting" is only actionable if
        the operator can tell whether it is one item or forty. Zero renders
        nothing at all, so a quiet queue adds no chrome. The number is folded
        into the link's accessible name rather than left as loose text, or a
        screen reader announces the tab and the badge as two separate things.
      -->
      <UBadge
        v-if="tab.badge"
        :color="tab.badgeColor || 'error'"
        variant="solid"
        size="sm"
        class="font-mono"
        data-testid="backoffice-tab-badge"
      >
        {{ tab.badge }}
      </UBadge>
    </NuxtLink>
  </nav>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'

/**
 * Horizontal tab bar for the admin backoffice.
 *
 * Deliberately not `<UTabs>`: these tabs are real routes, so they must stay
 * anchors (middle-click, copy link, prefetch). What it adds on top of a plain
 * list of links is the behaviour operators expect from a tab strip — roving
 * tabindex with direction-aware arrow-key movement for the RTL UI, an active
 * tab that scrolls itself into view on narrow screens, and longest-prefix
 * matching so `/admin` stops highlighting once a child tab is open (vue-router
 * marks it active on every nested route because it is their parent record).
 *
 * A tab whose label is someone else's text (a customer's name) can cap it
 * with `labelClass` and carry the full text in `title`; the label stays whole
 * in the DOM, so a screen reader still reads all of it.
 */
const props = defineProps({
  tabs: {
    type: Array,
    required: true,
  },
  label: {
    type: String,
    default: '',
  },
})

const route = useRoute()
const navEl = ref(null)
const tabEls = ref([])

function registerTab(el, index) {
  tabEls.value[index] = el?.$el ?? el ?? null
}

const activeIndex = computed(() => {
  const path = route.path.replace(/\/+$/, '') || '/'
  let best = -1
  let bestLength = -1

  props.tabs.forEach((tab, index) => {
    // A tab may carry a query (the enterprise page keeps the contract it
    // shows); which tab is current depends on the path alone.
    const to = tab.to.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
    const matches = tab.exact === true
      ? path === to
      : path === to || path.startsWith(`${to}/`)

    if (matches && to.length > bestLength) {
      best = index
      bestLength = to.length
    }
  })

  return best
})

const focusIndex = ref(Math.max(activeIndex.value, 0))

watch(activeIndex, (index) => {
  if (index < 0) return
  focusIndex.value = index
  nextTick(() => {
    tabEls.value[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })
}, { immediate: true })

function moveFocus(nextIndex) {
  const total = props.tabs.length
  if (!total) return

  const target = (nextIndex + total) % total
  focusIndex.value = target
  tabEls.value[target]?.focus?.()
}

function onKeydown(event) {
  // In an RTL document the visual "next" tab sits to the left, so arrow keys
  // are mapped through the writing direction to feel natural.
  const dir = navEl.value?.closest('[dir]')?.getAttribute('dir')
    || (import.meta.client ? document.documentElement.dir : 'ltr')
  const isRtl = dir === 'rtl'
  const forward = isRtl ? 'ArrowLeft' : 'ArrowRight'
  const backward = isRtl ? 'ArrowRight' : 'ArrowLeft'

  switch (event.key) {
    case forward:
      event.preventDefault()
      moveFocus(focusIndex.value + 1)
      break
    case backward:
      event.preventDefault()
      moveFocus(focusIndex.value - 1)
      break
    case 'Home':
      event.preventDefault()
      moveFocus(0)
      break
    case 'End':
      event.preventDefault()
      moveFocus(props.tabs.length - 1)
      break
    default:
      break
  }
}
</script>

<style scoped>
.backoffice-tabs {
  scrollbar-width: none;
  scroll-behavior: smooth;
}

.backoffice-tabs::-webkit-scrollbar {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .backoffice-tabs {
    scroll-behavior: auto;
  }
}
</style>
