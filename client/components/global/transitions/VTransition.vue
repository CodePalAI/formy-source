<template>
  <transition
    v-if="name === 'fade'"
    mode="out-in"
    enter-active-class="transition-opacity duration-200 ease-out motion-reduce:transition-none"
    enter-from-class="opacity-0"
    enter-to-class="opacity-100"
    leave-active-class="transition-opacity duration-150 ease-out motion-reduce:transition-none"
    leave-from-class="opacity-100"
    leave-to-class="opacity-0"
  >
    <slot />
  </transition>
  <Transition
    v-else
    :css="false"
    @enter="onEnter"
    @after-enter="onAfterTransition"
    @leave="onLeave"
    @after-leave="onAfterTransition"
    @enter-cancelled="onAfterTransition"
    @leave-cancelled="onAfterTransition"
  >
    <slot />
  </Transition>
</template>

<script setup>
import { usePreferredReducedMotion } from '@vueuse/core'
import { computed } from 'vue'

const ENTER_DURATION = 220
const LEAVE_DURATION = 180

const props = defineProps({
  name: {
    type: String,
    default: 'slideInUp'
  }
})

const preferredReducedMotion = usePreferredReducedMotion()
const activeTimers = new WeakMap()

const motionPreset = computed(() => {
  if (props.name === 'fadeHeight') {
    return {
      enterOpacity: '0',
      enterTransform: 'translateY(-8px)',
      leaveOpacity: '0',
      leaveTransform: 'translateY(-8px)',
    }
  }

  if (props.name === 'fadeHeightDown') {
    return {
      enterOpacity: '0',
      enterTransform: 'translateY(8px)',
      leaveOpacity: '0',
      leaveTransform: 'translateY(8px)',
    }
  }

  return {
    enterOpacity: '1',
    enterTransform: 'none',
    leaveOpacity: '1',
    leaveTransform: 'none',
  }
})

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
  element.style.willChange = 'height, opacity, transform'
  element.style.transition = [
    `height ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`,
    `opacity ${Math.min(duration, 160)}ms ease`,
    `transform ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`,
  ].join(', ')
}

function clearTransitionStyles(element) {
  clearTimer(element)
  element.style.height = ''
  element.style.opacity = ''
  element.style.transform = ''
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
  element.style.opacity = motionPreset.value.enterOpacity
  element.style.transform = motionPreset.value.enterTransform
  setTransitionStyles(element, ENTER_DURATION)
  void element.offsetHeight

  requestAnimationFrame(() => {
    element.style.height = `${element.scrollHeight}px`
    element.style.opacity = '1'
    element.style.transform = 'translateY(0px)'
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
  element.style.transform = 'translateY(0px)'
  setTransitionStyles(element, LEAVE_DURATION)
  void element.offsetHeight

  requestAnimationFrame(() => {
    element.style.height = '0px'
    element.style.opacity = motionPreset.value.leaveOpacity
    element.style.transform = motionPreset.value.leaveTransform
  })

  const timerId = window.setTimeout(done, LEAVE_DURATION)
  activeTimers.set(element, timerId)
}
</script>
