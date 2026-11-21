<template>
  <!-- Keeps the end of the page clear of the bar on phones. Always rendered so
       the server and hydrated layouts are the same height. -->
  <div
    class="h-24 md:hidden"
    aria-hidden="true"
  />
  <Transition
    enter-active-class="motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
    enter-from-class="motion-safe:translate-y-full"
    leave-active-class="motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-in"
    leave-to-class="motion-safe:translate-y-full"
  >
    <div
      v-show="visible"
      ref="bar"
      class="fixed inset-x-0 bottom-0 z-40 border-t border-ink-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-6px_20px_-12px_rgba(15,23,42,0.3)] md:hidden"
      data-testid="template-sticky-cta"
    >
      <TrackClick
        name="use_template_button_clicked_sticky"
        class="block"
      >
        <UButton
          block
          size="lg"
          color="primary"
          class="min-h-12"
          :to="to"
          :href="href"
          :target="target"
          :external="external"
          :label="label"
        />
      </TrackClick>
    </div>
  </Transition>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useElementSize, useEventListener, useIntersectionObserver, useMediaQuery } from '@vueuse/core'
import TrackClick from '~/components/global/TrackClick.vue'

// The template page's "use this template" action, pinned to the bottom of a
// phone screen once the hero's own button has scrolled away. It steps aside
// whenever it would compete with something the visitor is doing: the cookie
// choice, typing into the demo form, or the page's own action under the preview.
const props = defineProps({
  to: { type: [String, Object], default: undefined },
  href: { type: String, default: undefined },
  target: { type: String, default: undefined },
  external: { type: Boolean, default: false },
  label: { type: String, required: true },
  // The hero action: the bar appears only after it has scrolled above the viewport.
  heroTarget: { type: null, default: null },
  // The action under the preview: the bar hides while it is on screen.
  endTarget: { type: null, default: null },
})

const bar = ref(null)
const isPhone = useMediaQuery('(max-width: 767.98px)')
const heroPassed = ref(false)
const endInView = ref(false)
const typing = ref(false)
const consentHeight = useState('cookie-consent-height', () => 0)
const barHeight = useState('template-sticky-cta-height', () => 0)

useIntersectionObserver(() => props.heroTarget, ([entry]) => {
  if (!entry) return
  heroPassed.value = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0
})
useIntersectionObserver(() => props.endTarget, ([entry]) => {
  endInView.value = Boolean(entry?.isIntersecting)
})

// A virtual keyboard plus a pinned bar leaves almost no room for the field
// being filled, so the bar waits until the visitor leaves the field.
const isTextEntry = element => Boolean(element?.matches?.('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]'))
if (import.meta.client) {
  useEventListener(document, 'focusin', (event) => { typing.value = isTextEntry(event.target) })
  useEventListener(document, 'focusout', () => { typing.value = false })
}

const visible = computed(() => isPhone.value && heroPassed.value && !endInView.value
  && !typing.value && !(consentHeight.value > 0))

const { height } = useElementSize(bar, undefined, { box: 'border-box' })

// While the bar is up, keyboard focus and in-page jumps stop short of it
// (WCAG 2.4.11), and the support launcher sits above it.
let previousScrollPadding = null
const release = () => {
  barHeight.value = 0
  if (previousScrollPadding !== null) {
    document.documentElement.style.scrollPaddingBottom = previousScrollPadding
    previousScrollPadding = null
  }
}
watch([visible, height], ([shown, size]) => {
  if (import.meta.server) return
  if (!shown || !size) {
    release()
    return
  }
  barHeight.value = Math.ceil(size)
  if (previousScrollPadding === null) previousScrollPadding = document.documentElement.style.scrollPaddingBottom
  document.documentElement.style.scrollPaddingBottom = `${Math.ceil(size) + 8}px`
})
onBeforeUnmount(release)

defineExpose({ visible })
</script>
