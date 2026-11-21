<template>
  <UModal
    v-model:open="isOpen"
    :title="title"
    :description="pages.length ? t('employees.file.page_of', { n: index + 1, total: pages.length }) : undefined"
    :fullscreen="isPhone"
    :content="{ dir: direction }"
    :ui="{ content: isPhone ? '' : 'sm:max-w-4xl', body: 'p-0 sm:p-0' }"
  >
    <template #body>
      <div
        class="relative flex flex-col"
        data-testid="employees-lightbox"
      >
        <div
          ref="scroller"
          class="emp-lightbox__stage relative overflow-auto bg-ink-100"
          :class="isPhone ? 'h-[calc(100dvh-9rem)]' : 'h-[70vh]'"
        >
          <Transition name="emp-fade" mode="out-in">
            <img
              v-if="current?.image_url"
              :key="current.id"
              :src="current.image_url"
              :alt="t('employees.file.page_alt', { n: index + 1, name: title })"
              class="mx-auto block max-w-none select-none bg-white shadow-[var(--shadow-sm)]"
              :class="zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'"
              :style="{ width: `${zoom * 100}%`, maxWidth: zoom > 1 ? 'none' : '100%' }"
              draggable="false"
              @click="toggleZoom"
            >
          </Transition>
        </div>

        <div class="flex flex-wrap items-center gap-2 border-t border-ink-100 px-3 py-2">
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :icon="isRtl ? 'i-heroicons-chevron-right-20-solid' : 'i-heroicons-chevron-left-20-solid'"
            :aria-label="t('employees.file.prev_page')"
            :disabled="index === 0"
            @click="step(-1)"
          />
          <span class="text-sm tabular-nums text-ink-600" aria-live="polite">{{ t('employees.file.page_of', { n: index + 1, total: pages.length }) }}</span>
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :icon="isRtl ? 'i-heroicons-chevron-left-20-solid' : 'i-heroicons-chevron-right-20-solid'"
            :aria-label="t('employees.file.next_page')"
            :disabled="index >= pages.length - 1"
            @click="step(1)"
          />
          <div class="ms-auto flex items-center gap-1">
            <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-minus" :aria-label="t('employees.file.zoom_out')" :disabled="zoom <= ZOOMS[0]" @click="setZoom(-1)" />
            <span class="w-12 text-center text-xs tabular-nums text-ink-500">{{ Math.round(zoom * 100) }}%</span>
            <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-plus" :aria-label="t('employees.file.zoom_in')" :disabled="zoom >= ZOOMS[ZOOMS.length - 1]" @click="setZoom(1)" />
            <UButton
              v-if="canDownload && current"
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-arrow-down-tray"
              :label="t('employees.file.download_page')"
              class="ms-1"
              @click="$emit('download-page', current)"
            />
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * One document's pages at reading size: arrows (and the arrow keys, mirrored
 * in RTL) move between pages, a click or the buttons zoom, and a single page
 * can be downloaded as its own PDF. Full screen on a phone.
 */
import { computed, ref, watch } from 'vue'
import { useEventListener, useMediaQuery } from '@vueuse/core'

const ZOOMS = [1, 1.5, 2, 3]

const props = defineProps({
  open: { type: Boolean, default: false },
  pages: { type: Array, default: () => [] },
  start: { type: Number, default: 0 },
  title: { type: String, default: '' },
  canDownload: { type: Boolean, default: false },
})

const emit = defineEmits(['update:open', 'download-page'])

const { t } = useI18n()
const { direction, isRtl } = useAppDirection()
const isPhone = useMediaQuery('(max-width: 639px)')

const isOpen = computed({
  get: () => props.open,
  set: (value) => emit('update:open', value),
})

const index = ref(0)
const zoom = ref(1)
const scroller = ref(null)

const current = computed(() => props.pages[index.value] ?? null)

watch(() => [props.open, props.start], ([open]) => {
  if (!open) return
  index.value = Math.max(0, Math.min(props.pages.length - 1, props.start))
  zoom.value = 1
}, { immediate: true })

function step(delta) {
  const next = index.value + delta
  if (next < 0 || next >= props.pages.length) return
  index.value = next
  zoom.value = 1
}

function setZoom(direction) {
  const at = ZOOMS.indexOf(zoom.value)
  zoom.value = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at + direction))]
}

function toggleZoom() {
  zoom.value = zoom.value > 1 ? 1 : 2
}

// The arrows read in the page's direction: in RTL, ArrowLeft is "next".
useEventListener(typeof window !== 'undefined' ? window : null, 'keydown', (event) => {
  if (!props.open || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const forward = (event.key === 'ArrowLeft') === isRtl.value
    step(forward ? 1 : -1)
  } else if (event.key === '+' || event.key === '=') {
    setZoom(1)
  } else if (event.key === '-') {
    setZoom(-1)
  }
})
</script>

<style scoped>
.emp-fade-enter-active,
.emp-fade-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.emp-fade-enter-from,
.emp-fade-leave-to {
  opacity: 0;
}
</style>
