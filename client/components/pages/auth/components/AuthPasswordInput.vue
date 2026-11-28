<template>
  <TextInput
    v-bind="$attrs"
    :native-type="isVisible ? 'text' : 'password'"
    dir="ltr"
    :ui="mergedUi"
    @focus="$emit('focus', $event)"
    @blur="$emit('blur', $event)"
    @input-filled="$emit('input-filled')"
  >
    <template #trailing>
      <button
        type="button"
        class="inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-ink-50 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        :aria-label="toggleLabel"
        :aria-pressed="isVisible"
        :title="toggleLabel"
        @click="isVisible = !isVisible"
      >
        <UIcon
          :name="isVisible ? 'i-heroicons-eye-slash' : 'i-heroicons-eye'"
          class="h-5 w-5"
          aria-hidden="true"
        />
      </button>
    </template>
  </TextInput>
</template>

<script setup>
defineOptions({ inheritAttrs: false })

const props = defineProps({
  ui: {
    type: Object,
    default: () => ({}),
  },
})

defineEmits(['focus', 'blur', 'input-filled'])

const { t } = useI18n()
const { isRtl } = useAppDirection()
const isVisible = ref(false)
const toggleLabel = computed(() => isVisible.value
  ? t('auth.password.hide')
  : t('auth.password.show'))
// A password is left to right whether it is shown or hidden, but the toggle
// sits at the end of the page's direction (TextInput's trailing slot), so the
// room for it is reserved on that physical side.
const mergedUi = computed(() => ({
  ...props.ui,
  slots: {
    ...props.ui?.slots,
    // Last, so a caller's `px-*` cannot merge it away.
    input: [props.ui?.slots?.input, isRtl.value ? 'pl-12' : 'pr-12'].filter(Boolean).join(' '),
  },
}))
</script>