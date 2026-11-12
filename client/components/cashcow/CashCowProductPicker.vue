<template>
  <div class="rounded-xl border border-ink-200 bg-white p-3">
    <p
      v-if="loading"
      class="text-[0.8125rem] text-ink-600"
      role="status"
    >
      טוענים את המוצרים של החנות…
    </p>

    <p
      v-else-if="!available"
      class="text-[0.8125rem] leading-relaxed text-ink-600"
    >
      {{ unavailableText }}
    </p>

    <template v-else>
      <div class="flex items-center gap-2">
        <label
          :for="searchId"
          class="sr-only"
        >חיפוש מוצר</label>
        <UInput
          :id="searchId"
          v-model="query"
          :dir="fieldDir(query)"
          icon="i-heroicons-magnifying-glass-20-solid"
          placeholder="חיפוש מוצר"
          class="min-w-0 flex-1"
        />
        <span
          class="shrink-0 text-[0.8125rem] text-ink-600"
          aria-live="polite"
        >
          {{ selectedLabel }}
        </span>
      </div>

      <ul class="mt-2 grid max-h-64 gap-0.5 overflow-y-auto scrollbar-slim pe-1">
        <li
          v-for="product in visible"
          :key="product.id"
        >
          <label class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-ink-50">
            <input
              type="checkbox"
              class="size-4 shrink-0"
              :checked="modelValue.includes(product.id)"
              @change="toggle(product.id)"
            >
            <img
              v-if="product.image"
              :src="product.image"
              alt=""
              class="size-8 shrink-0 rounded-md object-cover"
              loading="lazy"
            >
            <span
              v-else
              class="grid size-8 shrink-0 place-items-center rounded-md bg-ink-50 text-ink-400"
              aria-hidden="true"
            >
              <UIcon
                name="i-heroicons-cube-20-solid"
                class="size-4"
              />
            </span>
            <span class="min-w-0 flex-1 truncate text-[0.9375rem] text-ink-800">{{ product.name }}</span>
          </label>
        </li>
      </ul>
      <p
        v-if="!visible.length"
        class="px-2 py-3 text-[0.8125rem] text-ink-600"
      >
        אין מוצר בשם הזה.
      </p>
    </template>
  </div>
</template>

<script setup>
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  products: { type: Array, default: () => [] },
  available: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  unavailableText: {
    type: String,
    default: 'לא הצלחנו לקרוא את רשימת המוצרים מקאשקאו כרגע, לכן הטופס יוצג בכל עמודי המוצר.',
  },
  emptyLabel: { type: String, default: 'כל המוצרים' },
})

const emit = defineEmits(['update:modelValue'])

const searchId = useId()
const query = ref('')

const visible = computed(() => {
  const term = query.value.trim().toLowerCase()
  const list = term ? props.products.filter((product) => product.name.toLowerCase().includes(term)) : props.products
  return list.slice(0, 200)
})

const selectedLabel = computed(() => {
  const count = props.modelValue.length
  if (!count) return props.emptyLabel
  return count === 1 ? 'נבחר מוצר אחד' : `נבחרו ${count} מוצרים`
})

function toggle(id) {
  const next = props.modelValue.includes(id)
    ? props.modelValue.filter((item) => item !== id)
    : [...props.modelValue, id]
  emit('update:modelValue', next)
}
</script>
