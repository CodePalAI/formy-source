<template>
  <div>
    <div class="flex flex-wrap items-center gap-2">
      <label
        :for="searchId"
        class="sr-only"
      >חיפוש טופס</label>
      <UInput
        :id="searchId"
        v-model="query"
        :dir="fieldDir(query)"
        icon="i-heroicons-magnifying-glass-20-solid"
        placeholder="חיפוש לפי שם הטופס"
        class="min-w-0 flex-1"
        size="lg"
      />
      <UButton
        v-if="createUrl"
        :to="createUrl"
        target="_blank"
        rel="noopener"
        color="neutral"
        variant="outline"
        size="lg"
        icon="i-heroicons-plus-20-solid"
        class="cc-press"
      >
        טופס חדש ב-Formy
        <span class="sr-only">(בלשונית חדשה)</span>
      </UButton>
    </div>

    <p
      v-if="!forms.length"
      class="mt-4 rounded-xl border border-dashed border-ink-200 px-4 py-5 text-[0.9375rem] leading-relaxed text-ink-600"
    >
      עוד אין טפסים בסביבת העבודה. צרו טופס ב-Formy — אפשר מתבנית מוכנה — והוא יופיע כאן כשתחזרו.
    </p>

    <p
      v-else-if="!visible.length"
      class="mt-4 text-[0.9375rem] text-ink-600"
    >
      אין טופס בשם הזה.
    </p>

    <div
      v-else
      class="mt-3 grid max-h-[22rem] gap-1.5 overflow-y-auto scrollbar-slim pe-1"
      role="radiogroup"
      :aria-label="label"
    >
      <label
        v-for="form in visible"
        :key="form.id"
        class="flex min-h-12 items-center gap-3 rounded-xl border px-3.5 py-2.5 t-fast"
        :class="[
          isUsable(form) ? 'cursor-pointer' : 'cursor-not-allowed',
          modelValue === form.id ? 'border-brand-500 bg-brand-50/60' : 'border-ink-200 hover:border-ink-300',
        ]"
      >
        <input
          type="radio"
          :name="searchId"
          :value="form.id"
          :checked="modelValue === form.id"
          :disabled="!isUsable(form)"
          class="size-4 shrink-0"
          @change="$emit('update:modelValue', form.id)"
        >
        <span class="min-w-0 flex-1">
          <span
            class="block truncate text-[0.9375rem] font-medium"
            :class="isUsable(form) ? 'text-ink-900' : 'text-ink-500'"
          >{{ form.title || 'טופס ללא שם' }}</span>
          <span
            v-if="!isUsable(form)"
            class="mt-0.5 block text-[0.8125rem] text-ink-600"
          >
            {{ form.is_closed ? 'הטופס סגור למילוי.' : 'הטופס עוד לא מפורסם.' }}
            <a
              :href="form.edit_url"
              target="_blank"
              rel="noopener"
              class="font-medium text-brand-700 underline underline-offset-4"
              @click.stop
            >פתיחה ב-Formy<span class="sr-only"> (בלשונית חדשה)</span></a>
          </span>
        </span>
        <UBadge
          v-if="!isUsable(form)"
          color="neutral"
          variant="subtle"
          size="sm"
        >
          {{ form.is_closed ? 'סגור' : 'טיוטה' }}
        </UBadge>
      </label>
    </div>
  </div>
</template>

<script setup>
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  forms: { type: Array, default: () => [] },
  modelValue: { type: [Number, null], default: null },
  createUrl: { type: String, default: null },
  label: { type: String, default: 'הטופס שיוצג בחנות' },
  // A document sent for signature does not need to be published: only the
  // customer it is addressed to ever opens it.
  requirePublic: { type: Boolean, default: true },
})

defineEmits(['update:modelValue'])

const searchId = useId()
const query = ref('')

const visible = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) return props.forms
  return props.forms.filter((form) => String(form.title || '').toLowerCase().includes(term))
})

function isUsable(form) {
  return !props.requirePublic || (form.visibility === 'public' && !form.is_closed)
}
</script>
