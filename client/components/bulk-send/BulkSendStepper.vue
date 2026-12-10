<template>
  <nav :aria-label="ariaLabel">
    <ol class="flex items-center gap-1 sm:gap-2">
      <li
        v-for="(step, index) in steps"
        :key="step.key"
        class="flex flex-1 items-center gap-1 sm:gap-2 last:flex-none"
      >
        <component
          :is="isReachable(index) ? 'button' : 'div'"
          :type="isReachable(index) ? 'button' : undefined"
          :aria-current="index === current ? 'step' : undefined"
          class="group flex min-w-0 items-center gap-2 rounded-full ps-1 pe-2 py-1 t-fast"
          :class="[
            isReachable(index) ? 'cursor-pointer hover:bg-ink-50' : 'cursor-default',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500',
          ]"
          @click="isReachable(index) && emit('select', index)"
        >
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold t-fast"
            :class="badgeClass(index)"
          >
            <UIcon
              v-if="index < current"
              name="i-heroicons-check"
              class="h-4 w-4"
              aria-hidden="true"
            />
            <span v-else>{{ index + 1 }}</span>
          </span>

          <!--
            The label is the only thing that tells a returning user which step
            they are on, so it survives to the smallest width for the active
            step and is dropped for the others rather than truncated into
            "Recipi…".

            The one-line hint that used to sit under it is gone: every step
            opens with its own title and subtitle immediately below this rail,
            so the hint was a third statement of the same sentence.
          -->
          <span
            class="min-w-0 truncate text-sm font-medium t-fast"
            :class="[
              index === current ? 'text-ink-900' : 'text-ink-500',
              index === current ? '' : 'hidden sm:block',
            ]"
          >{{ step.label }}</span>
        </component>

        <span
          v-if="index < steps.length - 1"
          class="h-px flex-1 rounded-full t-default"
          :class="index < current ? 'bg-brand-400' : 'bg-ink-200'"
          aria-hidden="true"
        />
      </li>
    </ol>
  </nav>
</template>

<script setup>
/**
 * Where you are in the send, and how much of it is left.
 *
 * A bulk send is the one action in the product that cannot be undone, so the
 * screen is broken into steps that each answer one question. The stepper is
 * what stops that feeling like a form that goes on forever: three labels, and
 * the last one is always "review".
 *
 * Completed steps are navigable and later ones are not — going back to change
 * the list is routine, but jumping to "review" a list that does not exist yet
 * would show a confident summary of nothing.
 */
const props = defineProps({
  steps: { type: Array, required: true },
  current: { type: Number, default: 0 },
  // How far the user has legitimately got. Anything beyond it is unreachable
  // regardless of how far they have been before.
  maxReached: { type: Number, default: 0 },
  ariaLabel: { type: String, default: '' },
})

const emit = defineEmits(['select'])

const isReachable = (index) => index <= props.maxReached && index !== props.current

const badgeClass = (index) => {
  if (index < props.current) return 'bg-brand-500 text-white'
  if (index === props.current) return 'bg-brand-500 text-white ring-4 ring-brand-100'

  return 'bg-ink-100 text-ink-500'
}
</script>
