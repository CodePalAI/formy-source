<template>
  <div :style="{ direction: 'rtl' }">
    <!-- Column headers -->
    <div
      v-if="forms.length > 0 || loading"
      class="hidden grid-cols-12 gap-3 rounded-xl border border-ink-100/80 bg-white/70 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-500 lg:grid"
    >
      <div class="col-span-3">שם הטופס</div>
      <div class="col-span-2">סוג טופס</div>
      <div class="col-span-1">פורסם</div>
      <div class="col-span-1">תגובות</div>
      <div class="col-span-2">תאריך יצירה</div>
      <div class="col-span-2">תאריך פרסום</div>
      <div class="col-span-1 text-end">פעולות</div>
    </div>

    <!-- Skeleton rows -->
    <div v-if="loading && forms.length === 0" class="flex flex-col gap-2">
      <div
        v-for="n in 4"
        :key="`s-${n}`"
        class="surface-panel-soft h-14 rounded-xl border border-ink-100/90 animate-pulse"
      />
    </div>

    <!-- Empty state -->
    <div
      v-else-if="forms.length === 0"
      class="surface-panel-soft rounded-xl border border-dashed px-4 py-16 text-center"
    >
      <UIcon name="i-heroicons-document-plus" class="mx-auto h-12 w-12 text-ink-400" />
      <h3 class="mt-4 text-lg font-semibold text-ink-900">{{ emptyTitle }}</h3>
      <p class="mt-1 text-sm text-ink-500">{{ emptyHint }}</p>
      <UButton
        v-if="status === 'all'"
        class="mt-6"
        color="primary"
        icon="i-heroicons-plus"
        label="יצירת טופס חדש"
        :to="{ name: 'forms-create' }"
      />
    </div>

    <!-- Rows -->
    <div v-else class="flex flex-col gap-2">
      <FormRow
        v-for="form in forms"
        :key="form.id"
        :form="form"
        :toggling-publish="pendingToggleId === form.id"
        :duplicating="pendingDuplicateId === form.id"
        @rename="$emit('rename', $event)"
        @toggle-publish="$emit('toggle-publish', $event)"
        @duplicate="$emit('duplicate', $event)"
        @delete="$emit('delete', $event)"
      />

      <!-- Loading more shimmer -->
      <div
        v-if="loadingMore"
        class="surface-panel-soft h-14 rounded-xl border border-ink-100/90 animate-pulse opacity-60"
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import FormRow from './FormRow.vue'

const props = defineProps({
  forms: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  loadingMore: { type: Boolean, default: false },
  status: { type: String, default: 'all' },
  pendingToggleId: { type: [String, Number, null], default: null },
  pendingDuplicateId: { type: [String, Number, null], default: null },
})

defineEmits(['rename', 'toggle-publish', 'duplicate', 'delete'])

const emptyTitle = computed(() => {
  if (props.status === 'public') return 'אין טפסים שפורסמו'
  if (props.status === 'draft') return 'אין טיוטות'
  return 'צרו את הטופס הראשון שלכם'
})

const emptyHint = computed(() => {
  if (props.status === 'public') return 'פרסם טופס כדי שיופיע ברשימה.'
  if (props.status === 'draft') return 'טפסים שטרם פורסמו יופיעו כאן.'
  return 'התחילו ביצירת טופס חדש לאיסוף תגובות.'
})
</script>
