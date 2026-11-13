<template>
  <UModal
    v-model:open="open"
    :title="template.name"
    :description="t('templates_page.gallery.demo_notice')"
    :close="{ 'aria-label': t('templates_page.gallery.close_preview'), class: 'min-h-11 min-w-11' }"
    :ui="{
      content: 'sm:max-w-3xl',
      body: 'min-h-0 overflow-y-auto p-0 sm:p-0',
      footer: 'flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between',
      wrapper: 'min-w-0 flex-1 pe-12',
      title: 'text-lg leading-snug',
      description: 'text-sm leading-6 text-ink-600',
    }"
    data-testid="template-gallery-preview"
    @after:leave="emit('closed')"
  >
    <template #body>
      <div v-if="isPending" class="space-y-5 p-6" role="status">
        <span class="sr-only">{{ t('templates_page.gallery.preview_loading') }}</span>
        <USkeleton v-for="n in 4" :key="n" class="h-16 w-full rounded-lg" aria-hidden="true" />
      </div>
      <div v-else-if="isError" class="px-6 py-10 text-center" role="alert" data-testid="gallery-preview-error">
        <h3 class="font-semibold text-ink-900">{{ t('templates_page.gallery.preview_error') }}</h3>
        <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.preview_error_body') }}</p>
        <UButton
          class="mt-4 min-h-11"
          color="neutral"
          variant="outline"
          :label="t('templates_page.my_templates.error_retry')"
          :loading="isFetching"
          @click="() => refetch()"
        />
      </div>
      <div v-else-if="!previewForm" class="px-6 py-10 text-center" data-testid="gallery-preview-unavailable">
        <h3 class="font-semibold text-ink-900">{{ t('templates_page.preview_unavailable_title') }}</h3>
        <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.preview_unavailable_body') }}</p>
      </div>
      <NuxtErrorBoundary v-else>
        <div
          class="flex min-h-80 flex-col bg-white"
          :class="[
            { dark: darkMode },
            previewForm.presentation_style === 'focused' ? 'h-[min(36rem,65dvh)]' : '',
          ]"
        >
          <OpenCompleteForm
            v-if="open"
            :key="template.slug"
            :form="previewForm"
            :mode="FormMode.DEMO"
            :dark-mode="darkMode"
            :scroll-page="false"
            class="min-h-0 w-full grow"
          >
            <template #after-submit="{ restart }">
              <div class="px-5 py-10 text-center" role="status" data-testid="gallery-demo-complete">
                <h3 class="text-lg font-semibold text-ink-900">{{ t('templates_page.gallery.demo_complete') }}</h3>
                <p class="mx-auto mt-2 max-w-md text-sm leading-6 text-ink-600">{{ t('templates_page.gallery.demo_notice') }}</p>
                <UButton
                  class="mt-4 min-h-11"
                  color="neutral"
                  variant="outline"
                  icon="i-heroicons-arrow-path"
                  :label="t('templates_page.demo_success.restart_cta')"
                  @click="restart"
                />
              </div>
            </template>
          </OpenCompleteForm>
        </div>
        <template #error>
          <p class="p-6 text-sm leading-6 text-ink-600" role="alert">
            {{ t('templates_page.gallery.preview_render_error') }}
          </p>
        </template>
      </NuxtErrorBoundary>
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="ghost"
        class="min-h-11 justify-center"
        :to="{ name: 'templates-slug', params: { slug: template.slug } }"
        target="_blank"
        icon="i-heroicons-arrow-top-right-on-square"
        :label="t('templates_page.gallery.details')"
      />
      <UButton
        v-if="previewForm && !isError"
        color="primary"
        class="min-h-11 justify-center"
        icon="i-heroicons-plus"
        :to="useTo || { name: 'forms-create', query: { template: template.slug } }"
        :label="t('templates_page.my_templates.action_use_long')"
        data-testid="gallery-preview-use"
      />
      <UButton
        v-else
        color="neutral"
        variant="outline"
        class="min-h-11 justify-center"
        :label="t('templates_page.gallery.close_preview')"
        @click="open = false"
      />
    </template>
  </UModal>
</template>

<script setup>
import { defineAsyncComponent } from 'vue'
import { usePreferredDark } from '@vueuse/core'
import cloneDeep from '~/lib/cloneDeep'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'

const props = defineProps({
  template: { type: Object, required: true },
  /** Where "use this template" goes; a guest-facing page passes its sign-up route. */
  useTo: { type: Object, default: null },
})
const emit = defineEmits(['closed'])
const open = defineModel('open', { type: Boolean, default: false })
const { t } = useI18n()
const prefersDark = usePreferredDark()
const OpenCompleteForm = defineAsyncComponent(() => import('~/components/open/forms/OpenCompleteForm.vue'))

provide('formHeadingDemoteLevel', 2)

const { data, isPending, isError, isFetching, refetch } = useTemplates().detail(
  () => props.template.slug,
  {
    enabled: open,
    transform: (template, { localize }) => localize(template),
    requestOptions: { retry: false },
    retry: 1,
  },
)

// Demo inputs must never mutate the cached template used to create a form.
const previewForm = computed(() => (
  Array.isArray(data.value?.structure?.properties) && data.value.structure.properties.length > 0
    ? cloneDeep(data.value.structure)
    : null
))
const darkMode = computed(() => (
  previewForm.value?.dark_mode === 'dark'
  || (previewForm.value?.dark_mode === 'auto' && prefersDark.value)
))
</script>
