<template>
  <TextInput
    v-for="field in dateFields"
    :id="`${idPrefix}-${field}`"
    :key="field"
    :model-value="draft[field]"
    :name="`${testPrefix}_${field}`"
    native-type="date"
    :label="t(`${labelPrefix}${field}`)"
    :help="field === 'history_from' ? t(`${labelPrefix}history_from_help`) : null"
    :prevent-enter="false"
    required
    dir="ltr"
    :data-testid="`${testPrefix}-${field.replaceAll('_', '-')}`"
    @update:model-value="$emit('change', { [field]: $event })"
  />
  <div
    class="min-w-0"
    :class="withHistory ? '' : 'sm:col-span-2 xl:col-span-1'"
  >
    <TextInput
      :id="`${idPrefix}-as-of`"
      :model-value="draft.as_of"
      :name="`${testPrefix}_as_of`"
      :label="t(`${labelPrefix}as_of`)"
      :help="t(`${labelPrefix}as_of_help`)"
      :prevent-enter="false"
      :max-char-limit="25"
      :spellcheck="false"
      autocomplete="off"
      required
      dir="ltr"
      :data-testid="`${testPrefix}-as-of`"
      @update:model-value="$emit('change', { as_of: $event })"
    />
    <UButton
      type="button"
      color="neutral"
      variant="link"
      size="xs"
      class="px-0"
      :data-testid="`${testPrefix}-set-now`"
      @click="$emit('change', { as_of: activationNow() })"
    >
      {{ t(`${labelPrefix}set_now`) }}
    </UButton>
  </div>
</template>

<script setup>
import TextInput from '~/components/forms/core/TextInput.vue'
import { activationNow } from '~/lib/backoffice/activation-range.js'

const props = defineProps({
  draft: { type: Object, required: true },
  idPrefix: { type: String, required: true },
  testPrefix: { type: String, required: true },
  labelPrefix: { type: String, required: true },
  withHistory: { type: Boolean, default: false },
})
defineEmits(['change'])
const { t } = useI18n()
const dateFields = computed(() => props.withHistory ? ['history_from', 'from', 'to'] : ['from', 'to'])
</script>
