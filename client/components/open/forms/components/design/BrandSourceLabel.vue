<template>
  <!--
    A design setting's label, plus where its value comes from right now.

    "From the organisation's brand" is a quiet chip: it explains why the
    control shows a value nobody set on this form. Once the form has a value
    of its own, the way back is a real button beside the label, worded as the
    destination ("back to the organisation's brand") rather than as an undo.
    With no brand in the picture it is the usual "reset", shown only once the
    value is actually off Formy's default.
  -->
  <span class="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
    <InputLabel
      v-if="showLabel"
      label=""
      :native-for="nativeFor"
    >{{ label }}</InputLabel>
    <slot name="after-label" />
    <span
      v-if="source === 'workspace'"
      class="inline-flex min-h-6 items-center gap-1 rounded-full bg-brand-50 px-2 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
      data-testid="brand-source-workspace"
    >
      <Icon
        name="i-lucide-building-2"
        class="size-3.5"
        aria-hidden="true"
      />
      {{ t('brand.source.workspace') }}
    </span>
    <button
      v-else-if="brandSets"
      type="button"
      :class="LINK"
      :aria-label="t('brand.source.follow_aria', { label })"
      data-testid="brand-source-follow"
      @click="emit('follow')"
    >
      <Icon
        name="i-lucide-undo-2"
        class="size-3.5 shrink-0 rtl:-scale-x-100"
        aria-hidden="true"
      />
      {{ t('brand.source.follow') }}
    </button>
    <button
      v-else-if="canReset"
      type="button"
      :class="LINK"
      :aria-label="t('brand.source.reset_aria', { label })"
      data-testid="brand-source-reset"
      @click="emit('reset')"
    >{{ t('editor.form_settings.customization.reset') }}</button>
  </span>
</template>

<script setup>
import InputLabel from '~/components/forms/core/components/InputLabel.vue'

defineProps({
  label: { type: String, required: true },
  /** Off where the control draws its own label; `label` then only names the buttons. */
  showLabel: { type: Boolean, default: true },
  nativeFor: { type: String, default: null },
  /** 'form' | 'workspace' | 'default', from `brandPropertySource`. */
  source: { type: String, default: 'default' },
  /** Whether the organisation's brand sets this property at all. */
  brandSets: { type: Boolean, default: false },
  /** Whether the form's own value is off Formy's default. */
  canReset: { type: Boolean, default: false },
})

const emit = defineEmits(['follow', 'reset'])
const { t } = useI18n()

// The same quiet text action the Design tab already uses for "reset". Its
// hit area reaches past the label row (the `after:` box), so a thumb finds it
// without the row growing.
const LINK = 'relative inline-flex min-h-6 items-center gap-1 rounded px-1 text-xs font-medium text-brand-600 underline underline-offset-2 after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300'
</script>
