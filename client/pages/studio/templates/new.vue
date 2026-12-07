<template>
  <div data-testid="studio-template-new">
    <StudioNoAccess v-if="forbidden" class="mt-4" />

    <template v-else>
      <!-- The quick builder leads its own panel with the title, so the page gets the window's height -->
      <header v-if="mode !== 'quick'" class="mb-5 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold leading-tight text-ink-900">{{ title }}</h1>
          <p class="mt-1.5 max-w-2xl text-sm leading-6 text-ink-600">{{ intro }}</p>
        </div>
        <UButton
          v-if="mode"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-arrow-small-right"
          :ui="{ leadingIcon: 'ltr:-scale-x-100' }"
          :to="{ name: 'studio-templates-new' }"
          :label="t('studio.templates.back_to_paths')"
          :disabled="busy"
          class="self-start"
          data-testid="studio-template-back-to-paths"
        />
      </header>

      <div v-if="!canWrite" class="mx-auto flex max-w-lg flex-col items-center rounded-2xl border border-ink-200/70 bg-white px-6 py-12 text-center" data-testid="studio-template-readonly">
        <UIcon name="i-heroicons-lock-closed" class="h-9 w-9 text-ink-300" aria-hidden="true" />
        <h2 class="mt-3 text-lg font-semibold text-ink-900">{{ t('studio.templates.readonly_title') }}</h2>
        <p class="mt-1 text-sm leading-6 text-ink-600">{{ t('studio.templates.readonly_body') }}</p>
        <UButton class="mt-4" color="neutral" variant="outline" :to="{ name: 'studio-new' }" :label="t('studio.templates.back')" />
      </div>

      <TemplatePathChoice v-else-if="!mode" class="max-w-3xl" />

      <div v-else-if="mode === 'word'" class="max-w-2xl">
        <!-- Word templates not available yet on this server: said plainly, with the way that works -->
        <div v-if="wordUnavailable" class="flex flex-col items-start gap-4 rounded-2xl border border-ink-200 bg-white px-5 py-6" role="status" data-testid="studio-template-word-unavailable">
          <p class="flex items-start gap-2 text-sm leading-6 text-ink-800 text-pretty">
            <UIcon name="i-heroicons-information-circle" class="mt-1 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            {{ wordUnavailable }}
          </p>
          <UButton color="primary" variant="soft" class="text-brand-700" icon="i-heroicons-squares-plus" :to="{ name: 'studio-templates-new', query: { mode: 'quick' } }" :label="t('studio.templates.unavailable_quick')" />
        </div>
        <template v-else>
          <TemplateWordDrop :busy="uploading" :error="uploadError" :file-name="uploadName" @file="uploadWord" />
          <!-- A PDF or an image is no Word file, but its headers can still be used: in the quick builder -->
          <div
            v-if="handoff"
            class="mt-3 flex flex-col items-start gap-3 rounded-2xl bg-brand-50/70 px-4 py-4 ring-1 ring-inset ring-brand-100"
            role="status"
            data-testid="studio-template-word-handoff"
          >
            <p class="flex items-start gap-2 text-sm leading-6 text-ink-900 text-pretty">
              <UIcon name="i-heroicons-light-bulb" class="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span>{{ handoff.kind === 'image' ? t('studio.templates.handoff_image') : t('studio.templates.handoff_pdf') }}</span>
            </p>
            <UButton
              color="primary"
              icon="i-heroicons-squares-plus"
              :label="t('studio.templates.handoff_go')"
              data-testid="studio-template-word-handoff-go"
              @click="handOff"
            />
          </div>
        </template>
      </div>

      <TemplateQuickBuilder
        v-else
        :workspace-id="workspaceId"
        :import-file="pendingImport"
        :saving="saving"
        :save-error="saveError"
        @save="createQuick"
        @import-taken="pendingImport = null"
      >
        <template #lead>
          <div class="flex items-center justify-between gap-3">
            <h1 class="min-w-0 text-xl font-semibold leading-tight text-ink-900">{{ title }}</h1>
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-arrow-small-right"
              :ui="{ leadingIcon: 'ltr:-scale-x-100' }"
              :to="{ name: 'studio-templates-new' }"
              :label="t('studio.templates.back_to_paths')"
              :disabled="busy"
              class="shrink-0"
              data-testid="studio-template-back-to-paths"
            />
          </div>
        </template>
      </TemplateQuickBuilder>
    </template>
  </div>
</template>

<script setup>
/**
 * A new template, two ways: an organisation's own Word file (uploaded here,
 * then read on the template's page) or the quick builder (built and saved
 * here). Either way the template's page follows, for the sample form.
 */
import { useStudioSaveBarClear } from '~/composables/studio/useStudioSaveBarClear'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import StudioNoAccess from '~/components/studio/StudioNoAccess.vue'
import TemplatePathChoice from '~/components/studio/templates/TemplatePathChoice.vue'
import TemplateWordDrop from '~/components/studio/templates/TemplateWordDrop.vue'
import TemplateQuickBuilder from '~/components/studio/templates/TemplateQuickBuilder.vue'
import { studioApi } from '~/api/studio'
import { useStudioGate } from '~/composables/studio/useStudioGate'
import { templateNameFromFile, wordFileProblem } from '~/lib/studio/templates'
import { importKind } from '~/lib/studio/templateImport'
import { readableServerMessage } from '~/lib/server-message'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
const { workspaceId, canWrite } = useStudioGate()

const mode = computed(() => (['word', 'quick'].includes(route.query.mode) ? route.query.mode : null))
const forbidden = ref(false)

const title = computed(() => {
  if (mode.value === 'word') return t('studio.templates.path_word_title')
  if (mode.value === 'quick') return t('studio.templates.path_quick_title')
  return t('studio.templates.new_title')
})

const intro = computed(() => {
  if (mode.value === 'word') return t('studio.templates.path_word_body')
  if (mode.value === 'quick') return t('studio.templates.quick_intro')
  return t('studio.templates.new_intro')
})

useChildBreadcrumbs(() => [
  { label: t('studio.generate.title'), to: { name: 'studio-new' } },
  { label: t('studio.templates.new_title') },
])
useOpnSeoMeta({ title: () => `${t('studio.templates.new_title')} · ${t('studio.title')}` })
useStudioSaveBarClear()

const busy = computed(() => uploading.value || saving.value)

function isForbidden(cause) {
  return Number(cause?.status ?? cause?.statusCode ?? 0) === 403
}

function refreshList() {
  return queryClient.invalidateQueries({ queryKey: ['studio', workspaceId.value, 'templates'] })
}

// --- A Word file ------------------------------------------------------------------

const uploading = ref(false)
const uploadError = ref('')
const uploadName = ref('')
/** The server's word that Word templates are not available yet (503): no retry, the quick builder instead. */
const wordUnavailable = ref('')

/** A PDF or an image dropped on the Word path: offered to the quick builder, its headers taken from it. */
const handoff = ref(null)
const pendingImport = ref(null)

function handOff() {
  if (!handoff.value) return
  pendingImport.value = handoff.value.file
  handoff.value = null
  router.push({ name: 'studio-templates-new', query: { mode: 'quick' } })
}

function uploadWord(file) {
  if (uploading.value) return
  const kind = importKind(file)
  if (kind === 'pdf' || kind === 'image') {
    uploadError.value = ''
    handoff.value = { file, kind }
    return
  }
  handoff.value = null
  const problem = wordFileProblem(file)
  if (problem) {
    uploadError.value = t(`studio.templates.${problem}`)
    return
  }
  uploadError.value = ''
  uploadName.value = file.name
  uploading.value = true
  studioApi.templates.uploadWord(workspaceId.value, file, templateNameFromFile(file.name))
    .then((response) => {
      const id = response?.template?.id
      if (id === undefined || id === null) throw new Error('missing template')
      refreshList()
      return router.replace({ name: 'studio-templates-id', params: { id: String(id) } })
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      const said = readableServerMessage(cause, { locale: locale.value })
      if (Number(cause?.status ?? cause?.statusCode ?? 0) === 503 && said) {
        wordUnavailable.value = said
        return
      }
      uploadError.value = said || t('studio.templates.upload_error')
    })
    .finally(() => {
      uploading.value = false
    })
}

// --- The quick builder --------------------------------------------------------------

const saving = ref(false)
const saveError = ref('')

function createQuick({ name, fields }) {
  if (saving.value) return
  saving.value = true
  saveError.value = ''
  studioApi.templates.createQuick(workspaceId.value, { ...fields, name_he: name })
    .then((response) => {
      const id = response?.template?.id
      if (id === undefined || id === null) throw new Error('missing template')
      refreshList()
      return router.replace({ name: 'studio-templates-id', params: { id: String(id) }, query: { step: 'test', saved: '1' } })
    })
    .catch((cause) => {
      if (isForbidden(cause)) {
        forbidden.value = true
        return
      }
      saveError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.save_error')
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
