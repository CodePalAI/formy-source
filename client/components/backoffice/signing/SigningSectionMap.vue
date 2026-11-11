<template>
  <aside class="sticky top-4 z-10">
    <details class="group rounded-xl border border-neutral-200 bg-white shadow-sm shadow-neutral-950/5 lg:hidden dark:border-neutral-800 dark:bg-neutral-950">
      <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-neutral-800 outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-200">
        <UIcon
          name="i-heroicons-list-bullet"
          class="size-4 shrink-0 text-neutral-400"
          aria-hidden="true"
        />
        <span class="grow">{{ t('admin.signing_service.sections_jump') }}</span>
        <span class="truncate text-neutral-500">{{ activeLabel }}</span>
        <UIcon
          name="i-heroicons-chevron-down"
          class="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <nav
        class="grid border-t border-neutral-200 p-1.5 dark:border-neutral-800"
        :aria-label="t('admin.signing_service.sections')"
      >
        <button
          v-for="section in sections"
          :key="section.id"
          type="button"
          class="flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary-500"
          :class="linkClass(section)"
          :aria-current="active === section.id ? 'location' : undefined"
          @click="select(section.id, true)"
        >
          <UIcon
            :name="section.icon"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          <span class="grow">{{ section.label }}</span>
          <span
            v-if="section.flag"
            class="size-2 rounded-full"
            :class="section.flag === 'error' ? 'bg-red-500' : 'bg-amber-500'"
            aria-hidden="true"
          />
        </button>
      </nav>
    </details>
    <nav
      class="hidden gap-0.5 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-sm shadow-neutral-950/5 lg:flex lg:flex-col dark:border-neutral-800 dark:bg-neutral-950"
      :aria-label="t('admin.signing_service.sections')"
    >
      <button
        v-for="section in sections"
        :key="section.id"
        type="button"
        class="flex items-center gap-2 rounded-lg px-3 py-2 text-start text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary-500"
        :class="linkClass(section)"
        :aria-current="active === section.id ? 'location' : undefined"
        :data-testid="`signing-section-link-${section.id}`"
        @click="select(section.id)"
      >
        <UIcon
          :name="section.icon"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="grow">{{ section.label }}</span>
        <span
          v-if="section.flag"
          class="size-2 rounded-full"
          :class="section.flag === 'error' ? 'bg-red-500' : 'bg-amber-500'"
          aria-hidden="true"
        />
      </button>
    </nav>
  </aside>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  sections: { type: Array, required: true },
  active: { type: String, default: '' },
})
const emit = defineEmits(['select'])
const { t } = useI18n()

const activeLabel = computed(() => props.sections.find(section => section.id === props.active)?.label || '')

function linkClass(section) {
  return props.active === section.id
    ? 'bg-primary-50 text-primary-800 dark:bg-primary-950/50 dark:text-primary-200'
    : 'text-neutral-600 hover:bg-neutral-50 hover:text-neutral-950 dark:text-neutral-400 dark:hover:bg-neutral-900 dark:hover:text-neutral-100'
}

function select(id, closeMobile = false) {
  if (closeMobile && import.meta.client) document.activeElement?.closest?.('details')?.removeAttribute('open')
  emit('select', id)
}
</script>
