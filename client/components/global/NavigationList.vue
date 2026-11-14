<!--
  NavigationList Component
  
  A reusable component for rendering navigation items with keyboard shortcuts, 
  tracking, and loading states.
  Single-character shortcuts are active only while this list has focus.
  
  Usage:
  <NavigationList
    :items="navigationItems"
    :loading="isLoading"
    :skeleton-filter="(item) => item.showSkeleton"
    tracking-name="sidebar_nav_click"
    :tracking-properties="(item) => ({ label: item.label })"
    button-class="w-full justify-start"
    @item-click="handleItemClick"
  />
  
  Item Structure:
  {
    label: string,
    icon?: string,
    to?: object,
    active?: boolean,
    kbd?: string[],
    onClick?: function,
    ...buttonProps
  }
-->
<template>
  <ul 
    ref="listRef"
    :class="listClass"
    :style="listClass.includes('overflow-x-auto') ? 'scrollbar-width: none; -ms-overflow-style: none;' : ''"
  >
    <li
      v-for="item in items"
      :key="item.label || item.id"
      :ref="(element) => setItemElement(item, element)"
    >
      <!-- Loading skeleton -->
      <USkeleton 
        v-if="loading && shouldShowSkeleton(item)"
        class="h-9 w-full rounded-md"
      />
      
      <!-- Regular navigation item -->
      <component 
        v-else
        :is="trackingEnabled ? TrackClick : 'div'"
        :name="trackingName"
        :properties="getTrackingProperties(item)"
      >
        <UButton
          v-bind="getButtonProps(item)"
          :class="buttonClass"
          @pointerenter="prefetchItem(item)"
          @focus="prefetchItem(item)"
          @click="handleClick(item)"
        >
          <template #trailing v-if="item.kbd || item.planFeature">
            <ProTag
              v-if="item.planFeature"
              :feature="item.planFeature"
              :interactive="false"
              class="ms-auto"
            />
            <span v-if="item.kbd" class="hidden sm:flex ms-auto" aria-hidden="true">
              <UKbd v-for="kbd in item.kbd" :key="kbd" :value="kbd" :class="kbdClass" />
            </span>
          </template>
        </UButton>
      </component>
    </li>
  </ul>
</template>

<script setup>
import { useActiveElement } from '@vueuse/core'
import TrackClick from '~/components/global/TrackClick.vue'
import ProTag from '~/components/app/ProTag.vue'

// Expose the root element for parent components to use with scroll/resize observers
const listRef = ref(null)
const itemElements = new WeakMap()
const activeElement = useActiveElement()
defineExpose({
  $el: listRef
})

const props = defineProps({
  items: {
    type: Array,
    required: true
  },
  loading: {
    type: Boolean,
    default: false
  },
  skeletonFilter: {
    type: Function,
    default: null
  },
  trackingEnabled: {
    type: Boolean,
    default: true
  },
  trackingName: {
    type: String,
    default: 'navigation_click'
  },
  trackingProperties: {
    type: [Object, Function],
    default: () => ({})
  },
  buttonClass: {
    type: String,
    default: 'w-full justify-start rounded-lg border border-transparent px-3 py-2 t-fast hover:border-ink-200 hover:bg-white/80'
  },
  // Optional styling hook for the keyboard-shortcut chips. The default UKbd
  // is a light chip, which disappears on a solid/branded button.
  kbdClass: {
    type: String,
    default: ''
  },
  listClass: {
    type: String,
    default: 'space-y-1'
  }
})

const emit = defineEmits(['item-click'])

// Setup keyboard shortcuts
const shortcuts = computed(() => {
  const shortcutMap = {}
  
  props.items.forEach(item => {
    if (item.kbd?.length && !isItemUnavailable(item)) {
      // Character-only shortcuts must not fire while reading another surface.
      if (item.kbd.length === 1 && item.kbd[0].length === 1
        && !listRef.value?.contains(activeElement.value)) return

      const shortcut = item.kbd.join('_').toLowerCase()
      shortcutMap[shortcut] = {
        handler: () => activateItem(item)
      }
    }
  })
  
  return shortcutMap
})

// Register shortcuts
defineShortcuts(shortcuts)

function shouldShowSkeleton(item) {
  if (typeof props.skeletonFilter === 'function') {
    return props.skeletonFilter(item)
  }
  return true
}

function getTrackingProperties(item) {
  if (typeof props.trackingProperties === 'function') {
    return props.trackingProperties(item)
  }
  return {
    label: item.label,
    ...props.trackingProperties
  }
}

function getButtonProps(item) {
  // Create a copy of the item without the onClick handler
  // eslint-disable-next-line no-unused-vars
  const { onClick, planFeature, kbd, ...buttonProps } = item
  return {
    type: 'button',
    'aria-current': item.active ? (item.to || item.href ? 'page' : 'true') : undefined,
    'aria-keyshortcuts': kbd?.join('+'),
    ...buttonProps
  }
}

function prefetchItem(item) {
  if (!isItemUnavailable(item) && item.to && item.prefetchOn === 'interaction') {
    void preloadRouteComponents(item.to)
  }
}

function handleClick(item) {
  if (isItemUnavailable(item)) return

  // Call the item's onClick handler if it exists
  if (typeof item.onClick === 'function') {
    item.onClick()
  }
  // UButton owns both internal and external link navigation.

  // Emit the click event for parent components
  emit('item-click', item)
}

function isItemUnavailable(item) {
  return item.disabled || item.loading || (props.loading && shouldShowSkeleton(item))
}

function setItemElement(item, element) {
  if (element) itemElements.set(item, element)
  else itemElements.delete(item)
}

function activateItem(item) {
  if (isItemUnavailable(item)) return
  const element = itemElements.get(item)?.querySelector('a, button')
  if (!element?.getClientRects().length || element.closest('[inert], [aria-hidden="true"]')) return
  element.click()
}
</script>

<style scoped>
/* Hide scrollbar for Chrome, Safari and Opera */
ul::-webkit-scrollbar {
  display: none;
}
</style> 