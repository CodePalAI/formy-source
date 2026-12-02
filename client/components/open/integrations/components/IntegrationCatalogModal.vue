<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-3xl' }"
    :title="t('integrations.catalog.title')"
    :description="t('integrations.catalog.description')"
  >
    <template #body>
      <div class="flex flex-col gap-5">
        <UInput
          v-model="search"
          :dir="fieldDir(search)"
          icon="i-heroicons-magnifying-glass"
          size="lg"
          autofocus
          :placeholder="t('integrations.catalog.search_placeholder')"
          :aria-label="t('integrations.catalog.search_placeholder')"
        >
          <template
            v-if="search"
            #trailing
          >
            <UButton
              color="neutral"
              variant="link"
              size="sm"
              icon="i-heroicons-x-mark"
              :aria-label="t('integrations.catalog.search_clear')"
              @click="search = ''"
            />
          </template>
        </UInput>

        <div
          v-for="section in visibleSections"
          :key="section.name"
        >
          <h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
            {{ section.name }}
          </h3>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <IntegrationListOption
              v-for="item in section.items"
              :key="item.id"
              :integration="item"
              :workspace="workspace"
              @select="onSelect"
            />
          </div>
        </div>

        <div
          v-if="!visibleSections.length"
          class="rounded-xl border border-dashed border-ink-200 py-10 text-center"
        >
          <UIcon
            name="i-heroicons-magnifying-glass"
            class="mx-auto h-8 w-8 text-ink-300"
          />
          <p class="mt-2 text-sm text-ink-500">
            {{ t('integrations.catalog.no_results', { query: search }) }}
          </p>
          <!-- A search that finds nothing is exactly the moment to ask for
               it, so the query becomes the request instead of a dead end. -->
          <UButton
            v-if="search.trim()"
            color="primary"
            variant="soft"
            class="mt-4"
            icon="i-heroicons-sparkles"
            :label="t('integrations.catalog.request.no_results_cta', { query: search.trim() })"
            data-testid="integration-request-from-empty"
            @click="requestPanel?.open(search.trim())"
          />
        </div>

        <IntegrationRequestPanel
          ref="requestPanel"
          :form-id="formId"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import IntegrationListOption from '~/components/open/integrations/components/IntegrationListOption.vue'
import IntegrationRequestPanel from '~/components/open/integrations/components/IntegrationRequestPanel.vue'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  show: { type: Boolean, required: true },
  // Map<sectionName, Record<key, integration>> straight from the registry.
  sections: { type: Object, required: true },
  // Context for a "please add this one" request sent from here.
  formId: { type: [String, Number], default: null },
  workspace: { type: Object, default: undefined },
})

const emit = defineEmits(['close', 'select'])
const { t } = useI18n()

const search = ref('')
const requestPanel = ref(null)

const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) emit('close')
  },
})

// Reopening should not inherit the last search, which would look like an
// empty catalogue.
watch(() => props.show, (open) => {
  if (open) {
    search.value = ''
    requestPanel.value?.reset()
  }
})

const visibleSections = computed(() => {
  const query = search.value.trim().toLowerCase()

  return Object.entries(props.sections)
    .map(([name, items]) => ({
      name,
      items: Object.values(items).filter((item) => {
        if (!query) return true
        return `${item.name} ${item.id}`.toLowerCase().includes(query)
      }),
    }))
    .filter(section => section.items.length > 0)
})

const onSelect = (key) => {
  emit('select', key)
}
</script>
