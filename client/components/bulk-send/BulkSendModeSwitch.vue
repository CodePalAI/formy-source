<template>
  <!--
    The first decision on the screen, because it changes what everything below
    it means.

    "Send to a list" is two different jobs that share a name. Either the sender
    already knows what the document says and needs signatures on it, or the
    sender knows nothing yet and needs two hundred people to each supply their
    own details. An onboarding form, a health declaration and a parental consent form
    are all the second kind, and the second kind needs no signing round at all.

    Presented as a choice rather than inferred from the form, because the same
    form is legitimately used both ways — but as a two-position switch rather
    than two paragraph-sized cards. It is a binary answered once and rarely
    revisited, and at card size it outweighed the form picker underneath it,
    which is the part of the screen the user is actually here to work in.
  -->
  <div>
    <div
      class="inline-flex rounded-full bg-ink-100 p-1"
      role="radiogroup"
      data-tour="bulk-mode"
      :aria-label="$t('bulk_send.mode.legend')"
    >
      <button
        v-for="(option, index) in options"
        :key="option.value"
        :ref="(el) => setButtonRef(el, index)"
        type="button"
        role="radio"
        :aria-checked="modelValue === option.value"
        :tabindex="option.value === activeOption.value ? 0 : -1"
        class="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        :class="modelValue === option.value
          ? 'bg-white text-ink-900 shadow-xs'
          : 'text-ink-600 hover:text-ink-800'"
        :data-testid="`bulk-mode-${option.value}`"
        @click="emit('update:modelValue', option.value)"
        @keydown.left.prevent="move(isRtl ? 1 : -1)"
        @keydown.right.prevent="move(isRtl ? -1 : 1)"
        @keydown.up.prevent="move(-1)"
        @keydown.down.prevent="move(1)"
      >
        <UIcon
          :name="option.icon"
          class="size-4 shrink-0"
          :class="modelValue === option.value ? 'text-brand-600' : 'text-ink-400'"
          aria-hidden="true"
        />
        {{ option.label }}
      </button>
    </div>

    <!--
      The help text for the chosen job only. Both at once is what the two cards
      did, and it asked the reader to hold two definitions in mind to pick one.
    -->
    <p class="mt-2 max-w-prose text-sm text-ink-500">
      {{ activeOption.help }}
    </p>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: 'fill' },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const { isRtl } = useAppDirection()

// Fill first: it is the more common job and the one that needs no setup, so
// the cheaper path is also the default one.
const options = computed(() => [
  {
    value: 'fill',
    icon: 'i-heroicons-pencil-square',
    label: t('bulk_send.mode.fill'),
    help: t('bulk_send.mode.fill_help'),
  },
  {
    value: 'sign',
    icon: 'i-heroicons-check-badge',
    label: t('bulk_send.mode.sign'),
    help: t('bulk_send.mode.sign_help'),
  },
])

const activeOption = computed(
  () => options.value.find((option) => option.value === props.modelValue) ?? options.value[0],
)

/**
 * The keyboard half of a radio group.
 *
 * A group of `role="radio"` buttons is one tab stop, not two: Tab reaches the
 * chosen option and the arrow keys move between them, which is what a screen
 * reader announces the moment the group is entered. Without this the control
 * claims to be a radio group and then behaves like two ordinary buttons, and
 * the arrow keys a user is told to press do nothing at all.
 */
const buttons = ref([])

const setButtonRef = (el, index) => {
  buttons.value[index] = el ?? null
}

const move = (step) => {
  const index = options.value.findIndex((option) => option.value === activeOption.value.value)
  // Wraps, because a two-position switch that stops at the end makes the
  // second press of the same key a no-op for no reason the user can see.
  const next = (index + step + options.value.length) % options.value.length

  emit('update:modelValue', options.value[next].value)
  buttons.value[next]?.focus()
}
</script>
