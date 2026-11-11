<template>
  <div>
    <template v-if="displayAll">
      <span
        v-if="template.is_new"
        class="inline-flex items-center gap-1 rounded-full bg-brand-gradient-strong px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white shadow-glow-brand"
      >
        <UIcon name="i-heroicons-sparkles-20-solid" class="h-3 w-3" />
        {{ $t('templates_page.new_badge') }}
      </span>
      <NuxtLink
        v-for="item in types"
        :key="item.slug"
        :to="{ name: 'templates-types-slug', params: { slug: item.slug } }"
        class="inline-flex items-center rounded-full bg-surface-muted px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-inset ring-ink-100"
      >
        {{ item.name }}
      </NuxtLink>
      <NuxtLink
        v-for="item in industries"
        :key="item.slug"
        :to="{ name: 'templates-industries-slug', params: { slug: item.slug } }"
        class="inline-flex items-center rounded-full bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
      >
        {{ item.name }}
      </NuxtLink>
    </template>
    <template v-else>
      <span
        v-if="types.length > 0"
        class="inline-flex items-center rounded-full bg-surface-muted px-2 py-1 text-xs font-medium text-ink-600 ring-1 ring-inset ring-ink-100"
      >
        {{ types[0].name }}
        <template v-if="types.length > 1">+{{ types.length - 1 }}</template>
      </span>
      <span
        v-if="industries.length > 0"
        class="inline-flex items-center rounded-full bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200"
      >
        {{ industries[0].name }}
        <template v-if="industries.length > 1">+{{ industries.length - 1 }}</template>
      </span>
    </template>
  </div>
</template>

<script setup>
import { computed } from "vue"
import { NuxtLink } from '#components'
import { useTemplateMeta } from "~/composables/data/useTemplateMeta"

const props = defineProps({
  template: {
    type: Object,
    required: true,
  },
  displayAll: {
    type: Boolean,
    default: false,
  },
})

const { getTemplateTypes, getTemplateIndustries } = useTemplateMeta()

const getTagKeys = (item) => {
  if (!item) {
    return []
  }

  return [
    item.slug,
    typeof item.name === 'string' ? item.name.trim().toLowerCase() : null,
  ].filter(Boolean)
}

const dedupeTags = (items, initialSeen = new Set()) => {
  const seen = new Set(initialSeen)

  return (items || []).filter((item) => {
    const keys = getTagKeys(item)

    if (keys.length === 0 || keys.some((key) => seen.has(key))) {
      return false
    }

    keys.forEach((key) => seen.add(key))
    return true
  })
}

const types = computed(() => dedupeTags(getTemplateTypes(props.template.types)))
const industries = computed(() => {
  const typeKeys = new Set(types.value.flatMap(getTagKeys))
  return dedupeTags(getTemplateIndustries(props.template.industries), typeKeys)
})
</script>
