<template>
  <div class="w-full">
    <div class="relative flex w-full items-center">
      <div
        class="min-w-0 flex-1 cursor-pointer"
        role="button"
        tabindex="0"
        :aria-expanded="showContent ? 'true' : 'false'"
        @click="onTitleClick"
        @keydown.enter.prevent="trigger"
        @keydown.space.prevent="trigger"
      >
        <slot name="title" />
      </div>

      <button
        type="button"
        class="absolute end-2 flex h-9 w-9 items-center justify-center rounded-full p-2 text-neutral-400 transition-colors duration-200 hover:text-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 motion-reduce:transition-none"
        :aria-expanded="showContent ? 'true' : 'false'"
        @click.stop="trigger"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="h-5 w-5 transform transition-transform duration-200 ease-out motion-reduce:transition-none"
          :class="{ 'rotate-180': showContent }"
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fill-rule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-11a1 1 0 10-2 0v3.586L7.707 9.293a1 1 0 00-1.414 1.414l3 3a1 1 0 001.414 0l3-3a1 1 0 00-1.414-1.414L11 10.586V7z"
            clip-rule="evenodd"
          />
        </svg>
      </button>
    </div>

    <Transition
      :css="false"
      @enter="onEnter"
      @after-enter="onAfterTransition"
      @leave="onLeave"
      @after-leave="onAfterTransition"
      @enter-cancelled="onAfterTransition"
      @leave-cancelled="onAfterTransition"
    >
      <div
        v-if="showContent"
        class="w-full overflow-hidden"
      >
        <slot />
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { usePreferredReducedMotion } from '@vueuse/core'
import { ref, watch } from 'vue'

const ENTER_DURATION = 220
const LEAVE_DURATION = 180

const props = defineProps({
  modelValue: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
const showContent = ref(Boolean(props.modelValue))
const preferredReducedMotion = usePreferredReducedMotion()
const activeTimers = new WeakMap()

watch(
  () => props.modelValue,
  (value) => {
    const nextValue = Boolean(value)

    if (nextValue !== showContent.value) {
      showContent.value = nextValue
    }
  },
)

function trigger() {
  const nextValue = !showContent.value

  showContent.value = nextValue
  emit('update:modelValue', nextValue)
}

function onTitleClick(event) {
  if (event.target instanceof Element && event.target.closest('a, button, input, select, textarea, label, [role="button"]')) {
    return
  }

  trigger()
}

function shouldReduceMotion() {
  return preferredReducedMotion.value === 'reduce'
}

function clearTimer(element) {
  const timerId = activeTimers.get(element)

  if (timerId) {
    window.clearTimeout(timerId)
    activeTimers.delete(element)
  }
}

function setTransitionStyles(element, duration) {
  element.style.overflow = 'hidden'
  element.style.willChange = 'height, opacity'
  element.style.transition = [
    `height ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`,
    `opacity ${Math.min(duration, 160)}ms ease`,
  ].join(', ')
}

function clearTransitionStyles(element) {
  clearTimer(element)
  element.style.height = ''
  element.style.opacity = ''
  element.style.overflow = ''
  element.style.transition = ''
  element.style.willChange = ''
}

function onAfterTransition(element) {
  clearTransitionStyles(element)
}

function onEnter(element, done) {
  clearTimer(element)

  if (shouldReduceMotion()) {
    clearTransitionStyles(element)
    done()
    return
  }

  element.style.height = '0px'
  element.style.opacity = '0'
  setTransitionStyles(element, ENTER_DURATION)
  void element.offsetHeight

  requestAnimationFrame(() => {
    element.style.height = `${element.scrollHeight}px`
    element.style.opacity = '1'
  })

  const timerId = window.setTimeout(done, ENTER_DURATION)
  activeTimers.set(element, timerId)
}

function onLeave(element, done) {
  clearTimer(element)

  if (shouldReduceMotion()) {
    clearTransitionStyles(element)
    done()
    return
  }

  element.style.height = `${element.scrollHeight}px`
  element.style.opacity = '1'
  setTransitionStyles(element, LEAVE_DURATION)
  void element.offsetHeight

  requestAnimationFrame(() => {
    element.style.height = '0px'
    element.style.opacity = '0'
  })

  const timerId = window.setTimeout(done, LEAVE_DURATION)
  activeTimers.set(element, timerId)
}
</script>
