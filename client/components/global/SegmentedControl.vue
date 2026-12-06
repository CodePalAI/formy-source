<template>
  <RadioGroupRoot
    class="relative isolate inline-flex items-stretch overflow-hidden border border-ink-200/80 bg-surface-sunken shadow-[inset_0_1px_2px_rgba(15,23,42,0.05)]"
    :class="[sizeClasses.root, fullWidth ? 'w-full' : '']"
    :model-value="selectedIndex"
    :aria-label="ariaLabel"
    :dir="direction"
    orientation="horizontal"
    loop
    @update:model-value="selectOption(options[$event])"
  >
    <RadioGroupItem
      v-for="(option, idx) in options"
      :key="getOptionKey(option)"
      :value="idx"
      :disabled="option.disabled"
      :title="option.title"
      class="relative flex min-w-0 items-center justify-center font-medium t-fast transition-[background-color,color,box-shadow] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] disabled:cursor-not-allowed disabled:opacity-60"
      :class="[
        separators ? 'not-first:before:absolute not-first:before:inset-y-2 not-first:before:start-0 not-first:before:w-px not-first:before:bg-ink-300/70' : '',
        sizeClasses.item,
        option.label ? sizeClasses.button : sizeClasses.iconButton,
        // Both states keep an identical 1px ring + font weight so toggling
        // never changes a button's box model — critical for non-Latin
        // scripts (e.g. Hebrew) where sub-pixel re-layout from color
        // transitions otherwise reads as a small horizontal shift.
        'ring-1 antialiased',
        // The admin console remaps ink to dark greys but not white or brand, so
        // it gets the selected chip of the dark tabs theme (app.config.ts).
        isSelected(option)
          ? 'bg-white text-brand-700 ring-ink-200/80 shadow-sm admin-dark:bg-neutral-800 admin-dark:text-white'
          : 'ring-transparent text-ink-600 hover:bg-white/80 hover:text-ink-900 admin-dark:hover:bg-neutral-800/60 admin-dark:hover:text-white',
        // Only hide the separator when there is one: `before:*` alone creates
        // an empty in-flow ::before, and the flex gap then widens the selected
        // option by 6px, so the options visibly jitter on every change.
        separators && isSelected(option) ? 'before:opacity-0' : '',
        option.class ? (typeof option.class === 'function' ? option.class(isSelected(option)) : option.class) : ''
      ]"
      @keydown="handleOptionKeydown($event, idx)"
    >
      <UIcon
        v-if="option.icon"
        :name="option.icon"
        aria-hidden="true"
        :class="[
          'transition-colors duration-180 ease-[cubic-bezier(0.22,1,0.36,1)]',
          sizeClasses.icon,
          'shrink-0',
          isSelected(option) ? 'text-brand-600 admin-dark:text-white' : 'text-ink-500'
        ]"
      />
      <span v-if="option.label" class="truncate">{{ option.label }}</span>
      <span v-if="option.srLabel" class="sr-only">{{ option.srLabel }}</span>
    </RadioGroupItem>
  </RadioGroupRoot>
</template>

<script setup>
import { RadioGroupItem, RadioGroupRoot } from 'reka-ui'

const props = defineProps({
  modelValue: {
    type: [String, Number, Boolean],
    default: null
  },
  options: {
    type: Array,
    required: true
  },
  ariaLabel: {
    type: String,
    default: ''
  },
  size: {
    type: String,
    default: 'md',
    validator: (value) => ['xs', 'sm', 'md', 'touch'].includes(value)
  },
  fullWidth: {
    type: Boolean,
    default: false
  },
  separators: {
    type: Boolean,
    default: true
  }
})

const emit = defineEmits(['update:modelValue'])

const { direction } = useAppDirection()

const sizeClasses = computed(() => {
  // `xs` is toolbar scale: it sits inside a compact chrome bar next to 28px
  // icon buttons, so the whole control (padding and border included) is 34px — a hair taller than
  // the plain buttons beside it, so it reads as a container of choices.
  if (props.size === 'xs') {
    return {
      root: 'rounded-lg p-0.5',
      item: 'rounded-md',
      button: 'h-7 gap-1.5 px-2.5 text-xs',
      iconButton: 'h-7 w-7',
      icon: 'h-3.5 w-3.5'
    }
  }

  if (props.size === 'sm') {
    return {
      root: 'rounded-xl p-1',
      item: 'rounded-lg',
      button: 'h-8 gap-1.5 px-3 text-xs',
      iconButton: 'h-8 w-8',
      icon: 'h-4 w-4'
    }
  }

  // `touch` is for controls that are the primary decision on a phone: a full
  // 44px target on small screens, dropping back to `md` once there is a cursor.
  if (props.size === 'touch') {
    return {
      root: 'rounded-xl p-1',
      item: 'rounded-lg',
      button: 'h-11 gap-1.5 px-4 text-sm sm:h-9 sm:px-3',
      iconButton: 'h-11 w-11 sm:h-9 sm:w-9',
      icon: 'h-4 w-4'
    }
  }

  return {
    root: 'rounded-xl p-1',
    item: 'rounded-lg',
    button: 'h-9 gap-1.5 px-3 text-sm',
    iconButton: 'h-9 w-9',
    icon: 'h-4 w-4'
  }
})

const selectedIndex = computed(() => props.options.findIndex(option => isSelected(option)))

function isSelected(option) {
  return option?.value === props.modelValue
}

function isOptionEnabled(option) {
  return Boolean(option) && !option.disabled
}

function enabledOptionIndexes() {
  return props.options.reduce((indexes, option, index) => {
    if (isOptionEnabled(option)) indexes.push(index)
    return indexes
  }, [])
}

function getOptionKey(option) {
  // Reka counts focusable items on mount, not when their disabled prop changes.
  return JSON.stringify([option.key ?? option.value, Boolean(option.disabled)])
}

function selectOption(option) {
  if (!option || option.disabled) return
  if (isSelected(option)) return
  emit('update:modelValue', option.value)
}

function focusOption(index, currentTarget) {
  nextTick(() => {
    const group = currentTarget?.closest?.('[role="radiogroup"]')
    const radio = group?.querySelectorAll?.('[role="radio"]')?.[index]
    if (radio && !radio.disabled) radio.focus()
  })
}

function handleOptionKeydown(event, currentIndex) {
  const enabledIndexes = enabledOptionIndexes()
  if (!enabledIndexes.length) return

  const currentEnabledIndex = enabledIndexes.indexOf(currentIndex)
  const fallbackIndex = currentEnabledIndex === -1 ? 0 : currentEnabledIndex
  let nextEnabledIndex = fallbackIndex
  let shouldSelect = false

  switch (event.key) {
    case 'ArrowRight':
      nextEnabledIndex = direction.value === 'rtl' ? fallbackIndex - 1 : fallbackIndex + 1
      shouldSelect = true
      break
    case 'ArrowLeft':
      nextEnabledIndex = direction.value === 'rtl' ? fallbackIndex + 1 : fallbackIndex - 1
      shouldSelect = true
      break
    case 'ArrowDown':
      nextEnabledIndex = fallbackIndex + 1
      shouldSelect = true
      break
    case 'ArrowUp':
      nextEnabledIndex = fallbackIndex - 1
      shouldSelect = true
      break
    case 'Home':
      nextEnabledIndex = 0
      break
    case 'End':
      nextEnabledIndex = enabledIndexes.length - 1
      break
    case 'Enter':
    case ' ':
      event.preventDefault()
      event.stopPropagation()
      selectOption(props.options[currentIndex])
      return
    default:
      return
  }

  event.preventDefault()
  event.stopPropagation()

  const normalizedIndex = (nextEnabledIndex + enabledIndexes.length) % enabledIndexes.length
  const nextIndex = enabledIndexes[normalizedIndex]
  if (shouldSelect) selectOption(props.options[nextIndex])
  focusOption(nextIndex, event.currentTarget)
}
</script>
