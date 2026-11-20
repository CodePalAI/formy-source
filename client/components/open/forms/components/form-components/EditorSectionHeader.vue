<template>
  <!--
    Section label for the inspector panels. A full-bleed hairline followed by a
    micro-label, rather than a label absolutely positioned on top of the rule —
    the overlay version had to repaint a white background behind itself, which
    broke on any panel that was not pure white.

    Optionally the whole row becomes the disclosure control for a collapsible
    group (see FieldSettingsGroup.vue). The two branches keep identical metrics,
    so every section in the panel lines up whether or not it can be folded away.
  -->
  <div>
    <hr
      v-if="showLine"
      class="-mx-4 border-t border-ink-100 mt-6"
    >

    <!--
      `<button>` takes phrasing content only, so the heading wraps the button
      rather than the other way round. Nesting an `<h2>` inside the button
      produced invalid markup that browsers re-parented during hydration.
    -->
    <h2
      v-if="collapsible"
      class="mb-3 mt-4"
    >
      <button
        type="button"
        :aria-expanded="String(expanded)"
        :aria-controls="controls"
        class="flex w-full items-center gap-x-2 rounded-md text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
        @click="$emit('toggle')"
      >
        <Icon
          :name="icon"
          :class="['w-3.5 h-3.5 shrink-0 text-ink-400', iconClass]"
        />
        <span class="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-500">
          {{ title }}
        </span>
        <slot name="trailing" />
        <Icon
          name="heroicons:chevron-down-20-solid"
          class="h-4 w-4 shrink-0 text-ink-400 transition-transform duration-200"
          :class="expanded ? 'rotate-180' : ''"
        />
      </button>
    </h2>

    <div
      v-else
      class="mb-3 mt-4 flex w-full items-center gap-x-2"
    >
      <Icon
        :name="icon"
        :class="['w-3.5 h-3.5 shrink-0 text-ink-400', iconClass]"
      />
      <h2 class="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-500">
        {{ title }}
      </h2>
      <slot name="trailing" />
    </div>
  </div>
</template>
  
<script setup>
defineProps({
icon: {
    type: String,
    required: true
},
title: {
    type: String,
    required: true
},
showLine: {
    type: Boolean,
    default: true
},
iconClass: {
    type: String,
    default: ''
},
collapsible: {
    type: Boolean,
    default: false
},
expanded: {
    type: Boolean,
    default: true
},
controls: {
    type: String,
    default: undefined
}
})

defineEmits(['toggle'])
</script>
