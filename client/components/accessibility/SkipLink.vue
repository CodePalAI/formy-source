<template>
  <div @focusin="refreshNavigation">
    <a :href="`#${mainId}`" class="a11y-skip-link" data-a11y-skip="main">
      {{ t('accessibility.skip_main') }}
    </a>
    <a
      v-if="hasNavigation"
      :href="`#${navigationId}`"
      class="a11y-skip-link"
      data-a11y-skip="navigation"
    >
      {{ t('accessibility.skip_navigation') }}
    </a>
  </div>
</template>

<script setup>
import { useEventListener } from '@vueuse/core'

const props = defineProps({
  mainId: { type: String, default: 'main' },
  navigationId: { type: String, default: 'primary-navigation' },
})

const { t } = useI18n()
const nuxtApp = useNuxtApp()
const hasNavigation = ref(false)

function refreshNavigation() {
  const target = document.getElementById(props.navigationId)
  hasNavigation.value = !!target && target.getClientRects().length > 0
}

onMounted(refreshNavigation)
useEventListener('resize', refreshNavigation)
const removePageHook = nuxtApp.hook('page:finish', () =>
  nextTick(refreshNavigation),
)
onBeforeUnmount(removePageHook)
</script>

<style scoped>
.a11y-skip-link {
  position: fixed;
  inset-block-start: 1rem;
  inset-inline-start: 1rem;
  z-index: 10000;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.a11y-skip-link:focus {
  inline-size: auto;
  block-size: auto;
  max-inline-size: calc(100vw - 2rem);
  padding: 0.75rem 1rem;
  overflow: visible;
  clip-path: none;
  white-space: normal;
  color: var(--color-ink-900);
  background: #ffffff;
  border: 1px solid var(--color-focus-ring);
  border-radius: 0.25rem;
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
