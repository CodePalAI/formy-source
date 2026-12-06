<template>
  <section
    class="px-4"
    :data-field-settings-group="id"
  >
    <EditorSectionHeader
      :icon="icon"
      :icon-class="iconClass"
      :title="title"
      :show-line="!first"
      :collapsible="collapsible"
      :expanded="isOpen"
      :controls="contentId"
      @toggle="toggle"
    >
      <template
        v-if="badge || $slots.badge"
        #trailing
      >
        <!--
          A count of the settings the author has actually moved off their
          default. On a collapsed group this is the only way to tell "nothing
          configured here" from "three rules hiding behind this chevron".
        -->
        <slot name="badge">
          <span class="shrink-0 rounded-full bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-700 ring-1 ring-inset ring-primary-200">{{ badge }}</span>
        </slot>
      </template>
    </EditorSectionHeader>

    <p
      v-if="description && isOpen"
      class="-mt-2 mb-3 text-xs leading-relaxed text-ink-500"
    >
      {{ description }}
    </p>

    <!--
      `v-show`, not `v-if`: several type-specific controls seed defaults onto
      the field from their own `mounted` hook (rating stars, scale bounds), so
      unmounting on collapse would re-run that seeding on every expand and
      quietly overwrite the author's edits.
    -->
    <div
      v-show="isOpen"
      :id="contentId"
      class="field-settings-group__body pb-1"
    >
      <slot />
    </div>
  </section>
</template>

<script setup>
import EditorSectionHeader from '~/components/open/forms/components/form-components/EditorSectionHeader.vue'
import { readStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'

const props = defineProps({
  /** Stable key — also the localStorage key suffix for the collapsed state. */
  id: { type: String, required: true },
  icon: { type: String, required: true },
  /** Extra classes for the section icon — used to tint it per block kind. */
  iconClass: { type: String, default: '' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  /** Skips the leading hairline; use on the first group in a panel. */
  first: { type: Boolean, default: false },
  collapsible: { type: Boolean, default: false },
  defaultOpen: { type: Boolean, default: true },
  /** Small pill showing how many settings differ from their default. */
  badge: { type: [String, Number], default: null },
})

const STORAGE_PREFIX = 'formy:field-settings-group:'

const contentId = computed(() => `field-settings-group-${props.id}`)

const isOpen = ref(props.collapsible ? props.defaultOpen : true)

// The author's choice sticks across field selections and page loads. Re-opening
// "Advanced" for every single field is the kind of papercut that makes a panel
// feel hostile. Read on mount rather than in setup so SSR and the first client
// render agree.
onMounted(() => {
  if (!props.collapsible) return

  const stored = readStorageItem('local', STORAGE_PREFIX + props.id)
  if (stored === '1') isOpen.value = true
  else if (stored === '0') isOpen.value = false
})

function toggle() {
  isOpen.value = !isOpen.value
  writeStorageItem('local', STORAGE_PREFIX + props.id, isOpen.value ? '1' : '0')
}

defineExpose({ isOpen })
</script>

<style scoped>
/*
  One rhythm for every control in every group, applied from the container
  rather than by each call site. Before this the same toggle was spelled
  `mt-2`, `mt-3` and `mt-4` in different branches of the same panel, so two
  fields with identical settings did not line up with each other.
*/
.field-settings-group__body :deep(> * + *) {
  margin-top: 0.875rem;
}

/* A run of switches reads as one list, so it gets tighter spacing than the
   gap between a switch and a full labelled input. */
.field-settings-group__body :deep(> .field-setting-toggle + .field-setting-toggle) {
  margin-top: 0.625rem;
}
</style>
