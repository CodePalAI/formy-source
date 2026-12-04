<template>
  <UPopover
    ref="popover"
    v-model:open="mentionState.open"
    :content="content"
    arrow
    @close="cancel"
  >
    <slot></slot>
    <template #content>
      <div class="p-2 max-h-[300px] flex flex-col" :dir="direction">
        <div class="flex items-center border-b -mx-2 px-2">
          <div class="font-semibold w-1/2 mb-2 flex-grow">
            הוספת אזכור
          </div>
          <input
            v-model="fallbackValue"
            :dir="fieldDir(fallbackValue) || direction"
            class="p-1 mb-2 text-sm w-1/2 border rounded-md hover:bg-neutral-50"
            placeholder="ערך ברירת מחדל"
          >
        </div>
        <div class="overflow-scroll pt-2">
          <!-- Form Fields -->
          <div class="w-full max-w-xs mb-2">
            <div class="text-sm text-neutral-500 mb-1">
              בחירת שדה
            </div>
            <div class="space-y-1">
              <div
                v-for="field in filteredMentions"
                :key="field.id"
                class="flex items-center p-2 rounded-md cursor-pointer hover:bg-neutral-100"
                :class="{ 'bg-brand-50 border border-brand-100 inset-0': selectedField?.id === field.id, 'border border-transparent': selectedField?.id !== field.id }"
                @click="selectField(field)"
                @dblclick="selectField(field, true)"
              >
                <BlockTypeIcon
                  :type="field.type"
                  class="me-2"
                />
                <p class="text-sm text-neutral-700 truncate">
                  {{ field.name }}
                </p>
              </div>
            </div>
          </div>

        </div>

        <!--
          A full date makes a folder per day, which is the opposite of sorting.
          Offered only where the result is a folder name, and only once a date
          field is actually selected, so the common case never sees it.
        -->
        <div
          v-if="showDateParts"
          class="border-t pt-2 -mx-2 px-2"
        >
          <div class="text-sm text-neutral-500 mb-1">
            {{ $t('mention.date_part_label') }}
          </div>
          <!--
            Announced as a radio group, and the selected one is heavier as well
            as tinted: three identical buttons distinguished only by colour tell
            a screen-reader user nothing about which part of the date they are
            about to insert.
          -->
          <div
            class="flex flex-wrap gap-1"
            role="radiogroup"
            :aria-label="$t('mention.date_part_label')"
          >
            <button
              v-for="option in datePartOptions"
              :key="option.value"
              type="button"
              role="radio"
              :aria-checked="datePartValue === option.value"
              class="rounded-md border px-2 py-1 text-sm"
              :class="datePartValue === option.value
                ? 'border-brand-200 bg-brand-50 font-semibold text-brand-700'
                : 'border-neutral-200 text-neutral-700 hover:bg-neutral-50'"
              @click="datePartValue = option.value"
            >
              {{ option.label }}
            </button>
          </div>
          <p class="mt-1 text-xs text-neutral-500">
            {{ $t('mention.date_part_help') }}
          </p>
        </div>

        <div class="flex border-t pt-2 -mx-2 px-2 justify-end space-x-2">
          <UButton
            size="sm"
            color="primary"
            class="px-6"
            :disabled="!selectedField"
            @click="insertMention" 
          >
            הוספה
          </UButton>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            @click="cancel"
          >
            ביטול
          </UButton>
        </div>
      </div>
    </template>
  </UPopover>
</template>
    
<script setup>
import BlockTypeIcon from '~/components/open/forms/components/BlockTypeIcon.vue'
import blocksTypes from '~/data/blocks_types.json'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  mentionState: {
    type: Object,
    required: true
  },
  mentions: {
    type: Array,
    required: true
  },
  content: {
    type: Object,
    default: () => ({ side: 'bottom', align: 'end' })
  },
  dateParts: {
    type: Boolean,
    default: false
  },
})

defineShortcuts({
  escape: () => {
    props.mentionState.open = false
  }
})

const selectedField = ref(null)
const fallbackValue = ref('')
const datePartValue = ref('full')
const { direction } = useAppDirection()
const { t } = useI18n()

const datePartOptions = computed(() => [
  { value: 'full', label: t('mention.date_part_full') },
  { value: 'year', label: t('mention.date_part_year') },
  { value: 'month', label: t('mention.date_part_month') },
])

// An "hours only" field is still `type: date` but holds no date, so the server
// ignores a part taken from one. Offering the choice anyway would let an author
// pick "month", save it, and never be told it does nothing.
const showDateParts = computed(() =>
  props.dateParts
  && selectedField.value?.type === 'date'
  && !selectedField.value?.time_only
)

const filteredMentions = computed(() => {
  return props.mentions.filter(mention => blocksTypes[mention.type]?.is_input ?? false)
})

function selectField(field, insert = false) {
  selectedField.value = {...field}
  datePartValue.value = 'full'
  if (insert) {
    insertMention()
  }
}

watch(() => props.mentionState.open, (newValue) => {
  if (newValue) {
    selectedField.value = null
    fallbackValue.value = ''
    datePartValue.value = 'full'
  }
})

const insertMention = () => {
  if (selectedField.value && props.mentionState.onInsert) {
    props.mentionState.onInsert({
      field: selectedField.value,
      fallback: fallbackValue.value,
      // 'full' is the behaviour that already existed, so it is carried as the
      // absence of a choice rather than as a value to be stored.
      datePart: showDateParts.value && datePartValue.value !== 'full'
        ? datePartValue.value
        : null
    })
  }
}

const cancel = () => {
  if (props.mentionState.onCancel) {
    props.mentionState.onCancel()
  }
}
</script>