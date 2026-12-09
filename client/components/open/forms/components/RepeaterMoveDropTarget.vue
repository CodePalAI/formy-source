<template>
  <div
    v-if="draggedId && draggedId !== repeaterId"
    class="relative mx-3 mb-3 min-w-0"
    :data-repeater-move-region="repeaterId"
    @click.stop
    @dragover.stop.prevent
  >
    <VueDraggable
      :model-value="dropBuffer"
      :group="dropGroup"
      :sort="false"
      :animation="0"
      :empty-insert-threshold="12"
      draggable=".repeater-move-transfer"
      class="flex min-h-16 flex-col justify-center rounded-lg border-2 border-dashed px-4 py-3 text-center"
      :class="eligibility.ok
        ? 'border-brand-400 bg-brand-50 text-brand-800 dark:border-brand-500 dark:bg-brand-950 dark:text-brand-100'
        : 'border-neutral-300 bg-neutral-50 text-neutral-600 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'"
      :data-repeater-drop-target="repeaterId"
      :aria-label="t('editor.field_options.repeater.move_drop_target')"
      @add="handleAdd"
    >
      <p class="pointer-events-none break-words text-sm font-medium">
        {{ t('editor.field_options.repeater.move_drop_target') }}
      </p>
      <p v-if="!eligibility.ok" class="pointer-events-none mt-1 break-words text-xs leading-5">
        {{ message(eligibility.blockers[0]) }}
      </p>
      <p v-else class="pointer-events-none mt-1 text-xs leading-5">
        {{ t('editor.field_options.repeater.move_drop_hint') }}
      </p>
    </VueDraggable>
  </div>
</template>

<script setup>
import { VueDraggable } from 'vue-draggable-plus'
import { useWorkingFormStore } from '~/stores/working_form'
import { useRepeaterFieldMove } from '~/composables/forms/useRepeaterFieldMove'
import { isCancelledFieldDrag } from '~/lib/forms/repeater-move'

const props = defineProps({ repeaterId: { type: String, required: true } })
const { t } = useI18n()
const store = useWorkingFormStore()
const draggedId = computed(() => store.draggingExistingFieldId)
const { check, move, message } = useRepeaterFieldMove(computed(() => Boolean(draggedId.value)))
// Deliberately one-way. VueDraggable may emit staging arrays during a transfer;
// only the validated store command is allowed to change the actual schema.
const dropBuffer = []
const eligibility = computed(() => check(draggedId.value, props.repeaterId))
const dropGroup = computed(() => ({
  name: 'form-elements',
  pull: false,
  put: () => Boolean(draggedId.value) && eligibility.value.ok,
}))

function handleAdd(event) {
  if (isCancelledFieldDrag(event)) return
  const fieldId = event?.data?.id ?? event?.clonedData?.id ?? draggedId.value
  if (fieldId && fieldId === draggedId.value) move(fieldId, props.repeaterId)
}
</script>
