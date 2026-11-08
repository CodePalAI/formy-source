<template>
  <div
    class="space-y-2"
    data-testid="block-editor"
  >
    <div
      v-if="!blocks.length"
      class="rounded-lg border border-dashed border-neutral-300 p-8 text-center dark:border-neutral-700"
    >
      <p class="text-sm text-neutral-500">
        {{ t('admin.backoffice.email_templates.editor.no_blocks') }}
      </p>
    </div>

    <div
      v-for="(block, index) in blocks"
      :key="index"
      class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
      :data-testid="`block-${index}`"
    >
      <div class="flex items-center gap-2 border-b border-neutral-200 px-3 py-1.5 dark:border-neutral-800">
        <UIcon
          :name="blockIcon(block.type)"
          class="size-4 text-neutral-400"
        />
        <span class="text-xs font-medium text-neutral-600 dark:text-neutral-300">
          {{ t(`admin.backoffice.email_templates.blocks.${block.type}`) }}
        </span>

        <div class="ms-auto flex items-center gap-0.5">
          <!--
            Reorder with buttons rather than drag-and-drop: the list is short,
            these work with a keyboard, and a drag handle in an RTL layout is
            one more thing to get wrong for no gain.
          -->
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-heroicons-arrow-up"
            :disabled="index === 0"
            :aria-label="t('admin.backoffice.email_templates.editor.move_up')"
            :data-testid="`block-up-${index}`"
            @click="move(index, -1)"
          />
          <UButton
            size="xs"
            variant="ghost"
            color="neutral"
            icon="i-heroicons-arrow-down"
            :disabled="index === blocks.length - 1"
            :aria-label="t('admin.backoffice.email_templates.editor.move_down')"
            :data-testid="`block-down-${index}`"
            @click="move(index, 1)"
          />
          <UButton
            size="xs"
            variant="ghost"
            color="error"
            icon="i-heroicons-trash"
            :aria-label="t('admin.backoffice.email_templates.editor.remove')"
            :data-testid="`block-remove-${index}`"
            @click="remove(index)"
          />
        </div>
      </div>

      <div class="space-y-2 p-3">
        <UTextarea
          v-if="hasText(block.type)"
          :model-value="block.text || ''"
          :dir="fieldDir(block.text)"
          :rows="block.type === 'paragraph' || block.type === 'panel' ? 3 : 1"
          autoresize
          class="w-full"
          :placeholder="t('admin.backoffice.email_templates.editor.text_placeholder')"
          :data-testid="`block-text-${index}`"
          @update:model-value="patch(index, { text: $event })"
          @focus="$emit('focus-field', { index, field: 'text' })"
        />

        <UInput
          v-if="block.type === 'button' || block.type === 'image'"
          :model-value="block.type === 'image' ? (block.src || '') : (block.url || '')"
          dir="ltr"
          size="sm"
          class="w-full font-mono text-xs"
          :placeholder="block.type === 'image' ? 'https://…' : '{{ app.url }}/…'"
          :data-testid="`block-url-${index}`"
          @update:model-value="patch(index, block.type === 'image' ? { src: $event } : { url: $event })"
          @focus="$emit('focus-field', { index, field: block.type === 'image' ? 'src' : 'url' })"
        />

        <UInput
          v-if="block.type === 'image'"
          :model-value="block.alt || ''"
          :dir="fieldDir(block.alt)"
          size="sm"
          class="w-full"
          :placeholder="t('admin.backoffice.email_templates.editor.alt_placeholder')"
          :data-testid="`block-alt-${index}`"
          @update:model-value="patch(index, { alt: $event })"
        />

        <!--
          One item per line. A repeater with add/remove buttons per row is more
          clicks to write a three-item list, which is what these always are.
        -->
        <UTextarea
          v-if="block.type === 'list'"
          :model-value="(block.items || []).join('\n')"
          :dir="fieldDir((block.items || []).join('\n'))"
          :rows="3"
          autoresize
          class="w-full"
          :placeholder="t('admin.backoffice.email_templates.editor.items_placeholder')"
          :data-testid="`block-items-${index}`"
          @update:model-value="patch(index, { items: toItems($event) })"
        />

        <UTextarea
          v-if="block.type === 'html'"
          :model-value="block.html || ''"
          dir="ltr"
          :rows="6"
          class="w-full font-mono text-xs"
          placeholder="<table>…</table>"
          :data-testid="`block-html-${index}`"
          @update:model-value="patch(index, { html: $event })"
        />

        <p
          v-if="block.type === 'html'"
          class="text-xs text-neutral-500"
        >
          {{ t('admin.backoffice.email_templates.editor.html_hint') }}
        </p>

        <UInput
          v-if="block.type === 'spacer'"
          :model-value="String(block.height ?? 24)"
          type="number"
          dir="ltr"
          size="sm"
          class="w-28"
          :data-testid="`block-height-${index}`"
          @update:model-value="patch(index, { height: Number($event) || 0 })"
        />
      </div>
    </div>

    <div class="flex flex-wrap gap-1.5 pt-1">
      <UButton
        v-for="type in types"
        :key="type"
        size="xs"
        variant="outline"
        color="neutral"
        :icon="blockIcon(type)"
        :data-testid="`block-add-${type}`"
        @click="add(type)"
      >
        {{ t(`admin.backoffice.email_templates.blocks.${type}`) }}
      </UButton>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  types: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:modelValue', 'focus-field'])

const { t } = useI18n()

const blocks = computed(() => props.modelValue || [])

const ICONS = {
  heading: 'i-heroicons-bars-2',
  paragraph: 'i-heroicons-bars-3-bottom-right',
  button: 'i-heroicons-cursor-arrow-rays',
  divider: 'i-heroicons-minus',
  spacer: 'i-heroicons-arrows-up-down',
  image: 'i-heroicons-photo',
  list: 'i-heroicons-list-bullet',
  panel: 'i-heroicons-information-circle',
  html: 'i-heroicons-code-bracket',
}

const TEXT_BLOCKS = new Set(['heading', 'paragraph', 'button', 'panel'])

const blockIcon = (type) => ICONS[type] || 'i-heroicons-square-2-stack'
const hasText = (type) => TEXT_BLOCKS.has(type)
const toItems = (value) => String(value).split('\n').filter((line) => line.trim() !== '')

// Replaced wholesale rather than mutated in place: the parent holds this array
// in a draft it compares against the saved copy to decide whether there are
// unsaved changes, and an in-place mutation would not register as a change.
function commit(next) {
  emit('update:modelValue', next)
}

function patch(index, changes) {
  commit(blocks.value.map((block, i) => (i === index ? { ...block, ...changes } : block)))
}

function add(type) {
  const seed = { type }
  if (type === 'list') seed.items = []
  if (type === 'spacer') seed.height = 24
  if (TEXT_BLOCKS.has(type)) seed.text = ''

  commit([...blocks.value, seed])
}

// Removing or reordering invalidates any index the parent is holding to
// aim a merge variable at. Clearing it makes the next insert land in the
// subject rather than in whatever block slid into the remembered slot.
function remove(index) {
  commit(blocks.value.filter((_, i) => i !== index))
  emit('focus-field', null)
}

function move(index, delta) {
  const target = index + delta
  if (target < 0 || target >= blocks.value.length) return

  const next = [...blocks.value]
  const swap = next[index]
  next[index] = next[target]
  next[target] = swap
  commit(next)
  emit('focus-field', null)
}
</script>
