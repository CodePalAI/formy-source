<template>
  <section class="flex flex-col gap-4" data-testid="studio-generate-template-picker">
    <DashboardErrorState
      v-if="error"
      :title="t('studio.generate.templates_error_title')"
      :description="t('studio.generate.templates_error_body')"
      :loading="fetching"
      data-testid="studio-generate-template-error"
      @retry="$emit('retry')"
    />

    <div v-else-if="loading" class="template-grid" aria-busy="true">
      <article v-for="index in 3" :key="index" class="rounded-2xl bg-white p-3 ring-1 ring-ink-200">
        <USkeleton class="aspect-[1/1.414] w-full rounded-xl" />
        <USkeleton class="mt-4 h-5 w-3/4 rounded" />
        <USkeleton class="mt-2 h-4 w-1/2 rounded" />
      </article>
    </div>

    <!-- A workspace with no template yet: both ways to one, never a passive wait -->
    <div v-else-if="!templates.length" class="flex flex-col gap-5" data-testid="studio-generate-template-empty">
      <div>
        <h2 class="text-lg font-semibold text-ink-900">{{ t('studio.templates.empty_title') }}</h2>
        <p class="mt-1 max-w-2xl text-sm leading-6 text-ink-600">{{ canWrite ? t('studio.templates.empty_body') : t('studio.templates.empty_readonly') }}</p>
      </div>
      <TemplatePathChoice v-if="canWrite" class="max-w-3xl" />
    </div>

    <div v-else ref="grid" class="template-grid">
      <article
        v-for="template in templates"
        :key="template.id"
        class="template-card group relative flex h-full flex-col rounded-2xl bg-white p-3 shadow-xs ring-1 t-fast"
        :class="[
          template.id === selectedId ? 'ring-2 ring-brand-500 shadow-lg' : 'ring-ink-200 hover:ring-brand-200 hover:shadow-md',
          template.status === 'failed' ? 'bg-ink-50/60' : '',
        ]"
        :data-testid="`studio-generate-template-${template.id}`"
        :data-status="template.status"
      >
        <span class="relative overflow-hidden rounded-xl bg-ink-50 ring-1 ring-ink-100">
          <img
            v-if="template.thumbnailUrl && !brokenThumbs.has(template.thumbnailUrl)"
            :src="template.thumbnailUrl"
            alt=""
            class="aspect-[1/1.414] w-full object-cover object-top"
            :class="template.status === 'ready' ? '' : 'opacity-40'"
            loading="lazy"
            decoding="async"
            @error="brokenThumbs.add(template.thumbnailUrl)"
          >
          <span v-else class="flex aspect-[1/1.414] w-full items-center justify-center bg-white p-6" aria-hidden="true">
            <span class="flex h-full w-full flex-col rounded-lg border border-ink-200 bg-ink-50/70 p-4">
              <span class="ms-auto h-3 w-2/3 rounded-full bg-ink-200" />
              <span class="mt-4 grid gap-2">
                <span class="h-2 rounded-full bg-ink-100" />
                <span class="h-2 w-4/5 rounded-full bg-ink-100" />
                <span class="h-2 w-3/5 rounded-full bg-ink-100" />
              </span>
              <span class="mt-auto h-2 rounded-full bg-ink-100" />
            </span>
          </span>

          <!-- Still being read, or not read: said on the page itself -->
          <span v-if="template.status !== 'ready'" class="absolute inset-0 flex items-center justify-center p-4">
            <span
              class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold shadow-sm ring-1 ring-inset"
              :class="template.status === 'failed' ? 'bg-white text-red-800 ring-red-200' : 'bg-white text-ink-800 ring-ink-200'"
            >
              <UIcon
                :name="template.status === 'failed' ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-arrow-path'"
                class="h-3.5 w-3.5 shrink-0"
                :class="template.status === 'failed' ? 'text-red-600' : 'text-brand-600 motion-safe:animate-spin'"
                aria-hidden="true"
              />
              {{ t(`studio.templates.status_${template.status}`) }}
            </span>
          </span>

          <span
            v-if="template.id === selectedId"
            class="absolute top-3 end-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white shadow-sm"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-check" class="h-4 w-4" />
          </span>
        </span>

        <!-- The card's own action: the whole card answers it; the menu sits above it -->
        <button
          type="button"
          class="card-main mt-3 text-start focus-visible:outline-none"
          :aria-pressed="template.status === 'ready' ? template.id === selectedId : undefined"
          :aria-describedby="`template-meta-${template.id}`"
          :data-testid="`studio-generate-template-open-${template.id}`"
          @click="open(template)"
        >
          <span class="line-clamp-2 text-base font-semibold leading-6 text-ink-900" dir="auto" :title="template.name">{{ template.name }}</span>
        </button>
        <span :id="`template-meta-${template.id}`" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-600">
          <span v-if="kindLabelKey(template)">{{ t(`studio.templates.${kindLabelKey(template)}`) }}</span>
          <span
            v-if="template.isDefault"
            class="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-800 ring-1 ring-inset ring-brand-100"
            :data-testid="`studio-template-default-${template.id}`"
          >{{ t('studio.templates.default_badge') }}</span>
        </span>

        <span class="mt-auto flex items-center justify-between gap-2 pt-3">
          <span
            class="inline-flex items-center gap-1.5 text-sm font-semibold"
            :class="template.status === 'ready' ? 'text-brand-700 group-hover:text-brand-800' : 'text-ink-700'"
            aria-hidden="true"
          >
            {{ template.status === 'ready' ? t('studio.generate.choose_template') : t('studio.templates.card_open') }}
            <UIcon name="i-heroicons-arrow-small-left" class="h-4 w-4 ltr:-scale-x-100" />
          </span>
          <UDropdownMenu v-if="canWrite" :items="menuItems(template)" :content="{ align: 'end' }">
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-ellipsis-horizontal"
              class="relative z-10"
              :aria-label="t('studio.templates.manage', { name: template.name })"
              :data-testid="`studio-template-manage-${template.id}`"
            />
          </UDropdownMenu>
        </span>
      </article>

      <NuxtLink
        v-if="canWrite"
        :to="{ name: 'studio-templates-new' }"
        class="template-card group flex h-full min-h-[16rem] flex-col items-center justify-center rounded-2xl border border-dashed border-ink-300 bg-white/60 p-5 text-center t-fast hover:border-brand-400 hover:bg-brand-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/70 focus-visible:ring-offset-2"
        data-testid="studio-template-new-card"
      >
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-xs ring-1 ring-ink-200 t-fast group-hover:ring-brand-200" aria-hidden="true">
          <UIcon name="i-heroicons-plus" class="h-6 w-6" />
        </span>
        <span class="mt-3 text-base font-semibold text-ink-900">{{ t('studio.templates.new') }}</span>
        <span class="mt-1 text-sm leading-6 text-ink-600">{{ t('studio.templates.new_card_body') }}</span>
      </NuxtLink>
    </div>

    <input ref="replaceInput" type="file" :accept="WORD_ACCEPT" class="sr-only" tabindex="-1" aria-hidden="true" data-testid="studio-template-replace-input" @change="onReplace">

    <UModal
      v-model:open="renameOpen"
      :title="t('studio.templates.rename_title')"
      :description="t('studio.templates.rename_body')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-600' }"
      @after:leave="returnFocusRenameOpen"
    >
      <template #body>
        <form id="studio-template-rename" novalidate @submit.prevent="confirmRename">
          <UFormField :label="t('studio.templates.name_label')" name="rename" :error="renameError || undefined">
            <UInput v-model="renameValue" :dir="fieldDir(renameValue)" autofocus class="w-full" :maxlength="120" data-testid="studio-template-rename-input" />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('studio.templates.cancel')" @click="renameOpen = false" />
          <UButton type="submit" form="studio-template-rename" color="primary" :loading="renaming" :label="t('studio.templates.rename_save')" data-testid="studio-template-rename-save" />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="deleteOpen"
      :title="deleteTarget ? t('studio.templates.delete_title', { name: deleteTarget.name }) : ''"
      :description="deleteTarget?.isDefault ? t('studio.templates.delete_body_default') : t('studio.templates.delete_body')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-700' }"
      @after:leave="returnFocusDeleteOpen"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('studio.templates.cancel')" @click="deleteOpen = false" />
          <UButton
            color="error"
            class="bg-red-700 hover:bg-red-800"
            icon="i-heroicons-trash"
            :loading="deleting"
            :label="t('studio.templates.delete_confirm')"
            data-testid="studio-template-delete-confirm"
            @click="confirmDelete"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>

<script setup>
/**
 * The workspace's templates, the first step of "טופס חדש": the default first,
 * a ready one chosen with a click, one being read (or not read) opened on its
 * own page. Each has its menu (open, rename, default, duplicate, another Word
 * file, delete), and the last card starts a new one.
 */
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import TemplatePathChoice from '~/components/studio/templates/TemplatePathChoice.vue'
import { WORD_ACCEPT, builderMade, kindLabelKey, wordFileProblem } from '~/lib/studio/templates'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

const props = defineProps({
  templates: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  fetching: { type: Boolean, default: false },
  error: { type: Boolean, default: false },
  selectedId: { type: [String, Number], default: null },
  canWrite: { type: Boolean, default: true },
  /** `{ rename, setDefault, duplicate, replaceFile, remove }`, each returning a promise. */
  manage: { type: Object, default: null },
})

const emit = defineEmits(['select', 'retry'])

const { t, locale } = useI18n()
const router = useRouter()
const alert = useAlert()
const { direction } = useAppDirection()
const grid = ref(null)
// A picture that does not load shows the drawn page instead of the browser's broken-image mark.
const brokenThumbs = reactive(new Set())

function templatePage(template, query = {}) {
  return { name: 'studio-templates-id', params: { id: template.id }, query }
}

function open(template) {
  if (template.status === 'ready') {
    emit('select', template)
    return
  }
  router.push(templatePage(template))
}

/** Back from a template: focus goes to the first one. */
function focusFirst() {
  grid.value?.querySelector('.card-main')?.focus()
}

defineExpose({ focusFirst })

function failure(cause, fallbackKey = 'studio.templates.action_error') {
  alert.error(readableServerMessage(cause, { locale: locale.value }) || t(fallbackKey))
}

/** A Word file or a builder template opens to be edited; any other is opened to be looked at. */
function editable(template) {
  return template.kind === 'word' || builderMade(template)
}

function menuItems(template) {
  const ready = template.status === 'ready'
  const main = [
    {
      label: editable(template) ? t('studio.templates.edit') : t('studio.templates.open'),
      icon: editable(template) ? 'i-heroicons-pencil-square' : 'i-heroicons-eye',
      onSelect: () => router.push(templatePage(template)),
    },
    { label: t('studio.templates.rename'), icon: 'i-heroicons-pencil', onSelect: () => openRename(template) },
  ]
  if (ready && !template.isDefault) main.push({ label: t('studio.templates.set_default'), icon: 'i-heroicons-star', onSelect: () => setDefault(template) })
  if (ready) main.push({ label: t('studio.templates.duplicate'), icon: 'i-heroicons-document-duplicate', onSelect: () => duplicate(template) })
  if (template.kind === 'word') main.push({ label: t('studio.templates.replace_file'), icon: 'i-heroicons-arrow-up-tray', onSelect: () => chooseReplacement(template) })
  return [
    main,
    [{ label: t('studio.templates.delete'), icon: 'i-heroicons-trash', color: 'error', onSelect: () => openDelete(template) }],
  ]
}

// --- Rename ---------------------------------------------------------------------------

const renameOpen = ref(false)
const returnFocusRenameOpen = useReturnFocus(() => renameOpen.value)
const renameTarget = ref(null)
const renameValue = ref('')
const renameError = ref('')
const renaming = ref(false)

function openRename(template) {
  renameTarget.value = template
  renameValue.value = template.name
  renameError.value = ''
  renameOpen.value = true
}

function confirmRename() {
  const target = renameTarget.value
  const value = renameValue.value.trim()
  if (!target || renaming.value) return
  if (!value) {
    renameError.value = t('studio.templates.name_required')
    return
  }
  if (value === target.name) {
    renameOpen.value = false
    return
  }
  renaming.value = true
  props.manage.rename(target.id, value)
    .then(() => {
      renameOpen.value = false
      alert.success(t('studio.templates.renamed'))
    })
    .catch((cause) => {
      renameError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.action_error')
    })
    .finally(() => {
      renaming.value = false
    })
}

// --- Default, duplicate ---------------------------------------------------------------

function setDefault(template) {
  props.manage.setDefault(template.id)
    .then(() => alert.success(t('studio.templates.defaulted', { name: template.name })))
    .catch(cause => failure(cause))
}

function duplicate(template) {
  props.manage.duplicate(template.id)
    .then(response => alert.success(t('studio.templates.duplicated', { name: response?.template?.name_he ?? response?.template?.name ?? template.name })))
    .catch(cause => failure(cause))
}

// --- Another Word file ------------------------------------------------------------------

const replaceInput = ref(null)
const replaceTarget = ref(null)

function chooseReplacement(template) {
  replaceTarget.value = template
  replaceInput.value?.click()
}

function onReplace(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  const target = replaceTarget.value
  if (!file || !target) return
  const problem = wordFileProblem(file)
  if (problem) {
    alert.error(t(`studio.templates.${problem}`))
    return
  }
  props.manage.replaceFile(target.id, file)
    .then(() => alert.success(t('studio.templates.replaced')))
    .catch(cause => failure(cause, 'studio.templates.upload_error'))
}

// --- Delete -------------------------------------------------------------------------------

const deleteOpen = ref(false)
const returnFocusDeleteOpen = useReturnFocus(() => deleteOpen.value)
const deleteTarget = ref(null)
const deleting = ref(false)

function openDelete(template) {
  deleteTarget.value = template
  deleteOpen.value = true
}

function confirmDelete() {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  props.manage.remove(target.id)
    .then(() => {
      deleteOpen.value = false
      alert.success(t('studio.templates.deleted'))
    })
    .catch((cause) => {
      deleteOpen.value = false
      // The only template (409) cannot go: the server says why, in Hebrew.
      failure(cause, Number(cause?.status ?? cause?.statusCode ?? 0) === 409 ? 'studio.templates.delete_only' : 'studio.templates.action_error')
    })
    .finally(() => {
      deleting.value = false
    })
}
</script>

<style scoped>
.template-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
}

@media (min-width: 640px) {
  .template-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1024px) {
  .template-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (min-width: 1280px) {
  .template-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

/* The card's button answers anywhere on the card */
.card-main::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: var(--radius-2xl);
}

.template-card:has(.card-main:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.template-card {
  transition-property: box-shadow, transform, background-color, border-color;
}

.template-card:active:not(:has(button[aria-haspopup]:active)) {
  transform: scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .template-card:active:not(:has(button[aria-haspopup]:active)) {
    transform: none;
  }
}
</style>
