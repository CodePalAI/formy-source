<template>
  <div>
    <div
      v-if="isLoading"
      class="space-y-3"
    >
      <USkeleton class="h-10 w-64" />
      <USkeleton class="h-96 w-full" />
    </div>

    <div
      v-else-if="loadError"
      class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300"
    >
      {{ t('admin.backoffice.list.error_title') }}
    </div>

    <div
      v-else
      class="flex flex-col gap-4"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {{ draft.name || t('admin.backoffice.email_templates.untitled') }}
            <UBadge
              v-if="!isNew"
              :color="statusColor(record?.status)"
              variant="subtle"
              size="sm"
            >
              {{ t(`admin.backoffice.email_templates.status.${record?.status}`) }}
            </UBadge>
            <UBadge
              v-if="record?.is_system"
              color="neutral"
              variant="subtle"
              size="sm"
            >
              {{ t('admin.backoffice.email_templates.system') }}
            </UBadge>
          </h2>
          <p class="mt-0.5 font-mono text-xs text-neutral-500">
            {{ draft.key || '—' }}
            <span v-if="!isNew"> · v{{ record?.version }}</span>
          </p>
        </div>

        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <UButton
            v-if="!isNew"
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-clock"
            data-testid="template-history"
            @click="isHistoryOpen = true"
          >
            {{ t('admin.backoffice.email_templates.history') }}
          </UButton>

          <UButton
            v-if="!isNew"
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-paper-airplane"
            :disabled="isDirty"
            data-testid="template-test"
            @click="isTestOpen = true"
          >
            {{ t('admin.backoffice.email_templates.send_test') }}
          </UButton>

          <UButton
            v-if="!isNew && record?.status !== 'active'"
            color="success"
            variant="solid"
            size="sm"
            icon="i-heroicons-check-badge"
            :loading="mutations.updateStatus.isPending.value"
            :disabled="isDirty || validationMessages.length > 0"
            data-testid="template-publish"
            @click="setStatus('active')"
          >
            {{ t('admin.backoffice.email_templates.publish') }}
          </UButton>

          <UButton
            v-if="!isNew && record?.status === 'active'"
            color="warning"
            variant="outline"
            size="sm"
            icon="i-heroicons-pause"
            :loading="mutations.updateStatus.isPending.value"
            data-testid="template-unpublish"
            @click="setStatus('draft')"
          >
            {{ t('admin.backoffice.email_templates.unpublish') }}
          </UButton>

          <UButton
            v-if="isNew"
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-down-tray"
            data-testid="template-import-open"
            @click="openImport"
          >
            {{ t('admin.backoffice.email_templates.import_json') }}
          </UButton>

          <UButton
            color="primary"
            size="sm"
            icon="i-heroicons-check"
            :loading="isSaving"
            :disabled="!isDirty && !isNew"
            data-testid="template-save"
            @click="save"
          >
            {{ t('admin.backoffice.email_templates.save') }}
          </UButton>
        </div>
      </div>

      <!--
        Publishing is gated on a clean save, not on a clean draft: the server
        validates the stored row, so an unsaved fix would let someone publish
        content nobody has actually validated.
      -->
      <UAlert
        v-if="isDirty && !isNew"
        color="warning"
        variant="subtle"
        icon="i-heroicons-pencil"
        :title="t('admin.backoffice.email_templates.unsaved')"
        data-testid="template-dirty"
      />

      <UAlert
        v-if="validationMessages.length"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.email_templates.validation_title')"
        data-testid="template-validation"
      >
        <template #description>
          <ul class="list-disc space-y-0.5 ps-4">
            <li
              v-for="(message, i) in validationMessages"
              :key="i"
            >
              {{ message }}
            </li>
          </ul>
        </template>
      </UAlert>

      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <fieldset
          :disabled="isSaving"
          class="min-w-0 space-y-4"
        >
          <UTabs
            v-model="tab"
            :items="tabs"
            :unmount-on-hide="false"
          >
            <template #content="{ item }">
              <!-- Content -->
              <div
                v-if="item.value === 'content'"
                class="space-y-3 pt-3"
              >
                <div
                  v-if="locales.length > 1"
                  class="flex gap-1"
                >
                  <UButton
                    v-for="code in locales"
                    :key="code"
                    size="xs"
                    :color="locale === code ? 'primary' : 'neutral'"
                    :variant="locale === code ? 'soft' : 'ghost'"
                    @click="locale = code"
                  >
                    {{ code }}
                  </UButton>
                </div>

                <UFormField :label="t('admin.backoffice.email_templates.subject')">
                  <UInput
                    v-model="body.subject"
                    :dir="fieldDir(body.subject)"
                    class="w-full"
                    data-testid="template-subject"
                    @focus="focusTarget = { kind: 'subject' }"
                  />
                </UFormField>

                <div
                  v-if="advertisingLabelApplies"
                  class="space-y-2"
                >
                  <USwitch
                    v-model="draft.advertising_label_enabled"
                    :label="t('admin.backoffice.email_templates.advertising_label', { label: options.advertising_label.text })"
                    :description="t('admin.backoffice.email_templates.advertising_label_hint')"
                    :aria-describedby="!draft.advertising_label_enabled ? 'template-advertising-label-warning' : undefined"
                    data-testid="template-advertising-label"
                  />
                  <p
                    v-if="!draft.advertising_label_enabled"
                    id="template-advertising-label-warning"
                    class="text-xs text-amber-700 dark:text-amber-300"
                    role="note"
                    data-testid="template-advertising-label-warning"
                  >
                    {{ t('admin.backoffice.email_templates.advertising_label_warning') }}
                  </p>
                </div>

                <UFormField
                  :label="t('admin.backoffice.email_templates.preheader')"
                  :description="t('admin.backoffice.email_templates.preheader_hint')"
                >
                  <UInput
                    v-model="body.preheader"
                    :dir="fieldDir(body.preheader)"
                    class="w-full"
                    data-testid="template-preheader"
                    @focus="focusTarget = { kind: 'preheader' }"
                  />
                </UFormField>

                <UFormField v-if="draft.body_format === 'html'">
                  <UTextarea
                    v-model="body.html"
                    dir="ltr"
                    :rows="20"
                    class="w-full font-mono text-xs"
                    data-testid="template-html"
                  />
                </UFormField>

                <BackofficeEmailsEmailBlockEditor
                  v-else
                  v-model="body.blocks"
                  :types="options?.block_types || []"
                  @focus-field="focusTarget = $event ? { kind: 'block', ...$event } : null"
                />
              </div>

              <!-- Settings -->
              <div
                v-else-if="item.value === 'settings'"
                class="space-y-3 pt-3"
              >
                <UFormField :label="t('admin.backoffice.email_templates.name')">
                  <UInput
                    v-model="draft.name"
                    :dir="fieldDir(draft.name)"
                    class="w-full"
                    data-testid="template-name"
                  />
                </UFormField>

                <UFormField
                  :label="t('admin.backoffice.email_templates.key')"
                  :description="t('admin.backoffice.email_templates.key_hint')"
                >
                  <UInput
                    v-model="draft.key"
                    dir="ltr"
                    class="w-full font-mono"
                    :disabled="record?.is_system"
                    data-testid="template-key"
                  />
                </UFormField>

                <UFormField :label="t('admin.backoffice.email_templates.description_field')">
                  <UTextarea
                    v-model="draft.description"
                    :dir="fieldDir(draft.description)"
                    :rows="2"
                    class="w-full"
                  />
                </UFormField>

                <UFormField
                  :label="t('admin.backoffice.email_templates.category_field')"
                  :description="t('admin.backoffice.email_templates.category_hint')"
                >
                  <USelect
                    v-model="draft.category"
                    class="w-full"
                    :items="categoryItems"
                    data-testid="template-category"
                  />
                </UFormField>

                <UFormField
                  :label="t('admin.backoffice.email_templates.trigger')"
                  :description="t('admin.backoffice.email_templates.trigger_hint')"
                >
                  <USelect
                    v-model="selectedTrigger"
                    class="w-full"
                    :items="triggerItems"
                    data-testid="template-trigger"
                  />
                </UFormField>

                <UFormField :label="t('admin.backoffice.email_templates.body_format')">
                  <USelect
                    v-model="draft.body_format"
                    class="w-full"
                    :items="formatItems"
                    data-testid="template-format"
                  />
                </UFormField>

                <div class="grid gap-3 sm:grid-cols-2">
                  <UFormField :label="t('admin.backoffice.email_templates.from_name')">
                    <UInput
                      v-model="draft.from_name"
                      :dir="fieldDir(draft.from_name)"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField :label="t('admin.backoffice.email_templates.reply_to')">
                    <UInput
                      v-model="draft.reply_to"
                      class="w-full"
                      type="email"
                      dir="ltr"
                      data-testid="template-reply-to"
                    />
                  </UFormField>
                </div>

                <UButton
                  v-if="!isNew && !record?.is_system"
                  color="error"
                  variant="outline"
                  size="sm"
                  icon="i-heroicons-trash"
                  :loading="mutations.remove.isPending.value"
                  data-testid="template-delete"
                  @click="destroy"
                >
                  {{ t('admin.backoffice.email_templates.delete') }}
                </UButton>
              </div>

              <!-- Variables -->
              <div
                v-else
                class="pt-3"
              >
                <p class="mb-2 text-xs text-neutral-500">
                  {{ t('admin.backoffice.email_templates.variables.hint') }}
                </p>
                <BackofficeEmailsEmailVariablePicker
                  :variables="activeVariables"
                  @insert="insertVariable"
                />
              </div>
            </template>
          </UTabs>
        </fieldset>

        <BackofficeEmailsEmailTemplatePreview
          :html="preview?.html || ''"
          :subject="preview?.subject || ''"
          :is-fetching="isPreviewing"
          :error="previewError"
          class="lg:sticky lg:top-4 lg:self-start"
          @refresh="renderPreview"
        />
      </div>

      <!-- Test send -->
      <UModal
        v-model:open="isTestOpen"
        :title="t('admin.backoffice.email_templates.send_test')"
      >
        <template #body>
          <UFormField
            :label="t('admin.backoffice.email_templates.test_email')"
            :description="t('admin.backoffice.email_templates.test_hint')"
          >
            <UInput
              v-model="testEmail"
              type="email"
              dir="ltr"
              class="w-full"
              data-testid="test-email"
            />
          </UFormField>
        </template>
        <template #footer>
          <UButton
            color="primary"
            :loading="mutations.sendTest.isPending.value"
            :disabled="!testEmail || isDirty"
            data-testid="test-send"
            @click="sendTest"
          >
            {{ t('admin.backoffice.email_templates.send') }}
          </UButton>
        </template>
      </UModal>

      <!--
        Import from a template file. It only fills the form: the template is
        stored when "שמירה" sends it through the usual endpoint and validation,
        and it lands as a draft like one typed by hand.
      -->
      <UModal
        v-model:open="isImportOpen"
        :title="t('admin.backoffice.email_templates.import_title')"
        :description="t('admin.backoffice.email_templates.import_hint')"
        :ui="{ content: 'sm:max-w-2xl' }"
      >
        <template #body>
          <UFormField :label="t('admin.backoffice.email_templates.import_label')">
            <UTextarea
              v-model="importText"
              :rows="12"
              dir="ltr"
              spellcheck="false"
              class="w-full font-mono text-xs"
              data-testid="template-import-text"
            />
          </UFormField>
          <p
            v-if="importError"
            role="alert"
            class="mt-2 text-sm text-red-600 dark:text-red-400"
            data-testid="template-import-error"
          >
            {{ importError }}
          </p>
        </template>
        <template #footer>
          <UButton
            color="primary"
            icon="i-heroicons-arrow-down-tray"
            :disabled="!importText.trim()"
            data-testid="template-import-apply"
            @click="applyImport"
          >
            {{ t('admin.backoffice.email_templates.import_apply') }}
          </UButton>
        </template>
      </UModal>

      <!-- Version history -->
      <UModal
        v-model:open="isHistoryOpen"
        :title="t('admin.backoffice.email_templates.history')"
        :ui="{ content: 'sm:max-w-2xl' }"
      >
        <template #body>
          <p
            v-if="!versions.length"
            class="text-sm text-neutral-500"
          >
            {{ t('admin.backoffice.email_templates.no_history') }}
          </p>
          <ul
            v-else
            class="divide-y divide-neutral-200 dark:divide-neutral-800"
            data-testid="version-list"
          >
            <li
              v-for="version in versions"
              :key="version.version"
              class="flex items-center gap-3 py-2"
            >
              <span class="w-12 shrink-0 font-mono text-xs text-neutral-500">v{{ version.version }}</span>
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm text-neutral-800 dark:text-neutral-200">
                  {{ version.note || t('admin.backoffice.email_templates.no_note') }}
                </p>
                <p class="text-xs text-neutral-500">
                  {{ version.author || '—' }} · <BackofficeTimeAgo :value="version.created_at" />
                </p>
              </div>
              <UButton
                size="xs"
                variant="outline"
                color="neutral"
                :loading="mutations.rollback.isPending.value"
                :data-testid="`rollback-${version.version}`"
                @click="rollback(version.version)"
              >
                {{ t('admin.backoffice.email_templates.restore') }}
              </UButton>
            </li>
          </ul>
        </template>
      </UModal>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import cloneDeep from '~/lib/cloneDeep'
import { useDebounceFn } from '@vueuse/core'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeEmailTemplate, useBackofficeEmailTemplateMutations, useBackofficeEmailTemplateOptions, useBackofficeEmailTemplateVersions } from '~/composables/query/useBackoffice.js'
import { emailTemplateStatusColor } from '~/lib/backoffice/emails.js'
import { fieldDir } from '~/lib/bidi.js'
import { parseEmailTemplateJson } from '~/lib/backoffice/email-template-import.js'
import { useEmailEditorDraft } from '~/composables/useEmailEditorDraft.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const toast = useAlert()

const uuid = computed(() => String(route.params.uuid || ''))
const isNew = computed(() => uuid.value === 'new')

const { data: options } = useBackofficeEmailTemplateOptions()
const recordUuid = computed(() => (isNew.value ? null : uuid.value))
const { data: record, isLoading: isRecordLoading, error: loadError } = useBackofficeEmailTemplate(recordUuid)
const { data: versionData } = useBackofficeEmailTemplateVersions(recordUuid)
const mutations = useBackofficeEmailTemplateMutations()

const isLoading = computed(() => !isNew.value && isRecordLoading.value)
const versions = computed(() => versionData.value?.versions || [])

const BLANK = {
  key: '',
  name: '',
  description: '',
  category: 'lifecycle',
  advertising_label_enabled: true,
  trigger_key: '',
  body_format: 'blocks',
  default_locale: 'he',
  from_name: '',
  reply_to: '',
  content: { he: { subject: '', preheader: '', blocks: [] } },
}

function templateDraft(source) {
  const fields = Object.fromEntries(Object.keys(BLANK).map((key) => [key, source[key] ?? BLANK[key]]))
  fields.content = Object.fromEntries(
    Object.entries(fields.content).map(([code, entry]) => [code, { ...entry, blocks: entry.blocks || [] }]),
  )
  fields.content[fields.default_locale] ||= BLANK.content.he
  return fields
}

const { draft, isDirty, signature: serialise, load, commit, markClean } = useEmailEditorDraft(record, BLANK, {
  map: templateDraft,
  confirmLeave: () => window.confirm(t('forms.unsaved_changes_confirm')),
})
const locale = ref(draft.default_locale)

watch(
  () => [draft.default_locale, Object.keys(draft.content).join('|')],
  () => {
    if (!draft.content[locale.value]) locale.value = draft.default_locale
  },
)

const locales = computed(() => Object.keys(draft.content || {}))
const selectedTrigger = computed({
  get: () => draft.trigger_key || '__manual__',
  set: (value) => { draft.trigger_key = value === '__manual__' ? '' : value },
})

// The block editor writes through this, so it must be the live nested object
// rather than a copy — an accessor returning a clone would drop every keystroke.
const body = computed(() => draft.content[locale.value])

const isSaving = computed(() => mutations.create.isPending.value || mutations.update.isPending.value)

const validationMessages = computed(() =>
  Object.entries(record.value?.validation_errors || {}).flatMap(([code, list]) =>
    (Array.isArray(list) ? list : [list]).map((message) => `${code}: ${message}`),
  ),
)

const activeVariables = computed(() => {
  const trigger = (options.value?.triggers || []).find((row) => row.key === draft.trigger_key)
  return trigger?.variables || options.value?.global_variables || {}
})

const tab = ref('content')
const tabs = computed(() => [
  { value: 'content', label: t('admin.backoffice.email_templates.tab_content'), icon: 'i-heroicons-document-text' },
  { value: 'settings', label: t('admin.backoffice.email_templates.tab_settings'), icon: 'i-heroicons-cog-6-tooth' },
  { value: 'variables', label: t('admin.backoffice.email_templates.tab_variables'), icon: 'i-heroicons-variable' },
])

const categoryItems = computed(() =>
  (options.value?.categories || []).map((value) => ({
    label: t(`admin.backoffice.emails.category_${value}`),
    value,
  })),
)

const advertisingLabelApplies = computed(() =>
  Boolean(options.value?.advertising_label?.text)
  && (options.value?.advertising_label?.categories || []).includes(draft.category),
)

const triggerItems = computed(() => [
  { label: t('admin.backoffice.email_templates.manual_trigger'), value: '__manual__' },
  ...(options.value?.triggers || []).map((row) => ({ label: row.label, value: row.key })),
])

const formatItems = computed(() =>
  (options.value?.formats || []).map((value) => ({
    label: t(`admin.backoffice.email_templates.format.${value}`),
    value,
  })),
)

/* --- Preview ---------------------------------------------------------- */

const preview = ref(null)
const previewError = ref(null)
const isPreviewing = ref(false)
let previewToken = 0

function renderPreview() {
  // Tokened rather than debounced-and-cancelled: two renders in flight can
  // still resolve out of order, and showing the older one is worse than the
  // wasted request.
  const token = ++previewToken
  isPreviewing.value = true

  return backofficeApi.previewEmailTemplate({
      body_format: draft.body_format,
      category: draft.category,
      reply_to: draft.reply_to || null,
      advertising_label_enabled: draft.advertising_label_enabled,
      subject: body.value.subject || '',
      preheader: body.value.preheader || '',
      blocks: body.value.blocks || [],
      html: body.value.html || '',
      locale: locale.value,
      trigger_key: draft.trigger_key || null,
    })
    .then((result) => {
      if (token !== previewToken) return
      preview.value = result
      previewError.value = null
    })
    .catch((error) => {
      if (token !== previewToken) return
      previewError.value = error
    })
    .finally(() => {
      if (token === previewToken) isPreviewing.value = false
    })
}

const schedulePreview = useDebounceFn(renderPreview, 400)

watch(
  () => [serialise(), locale.value],
  () => schedulePreview(),
  { immediate: true },
)

/* --- Variable insertion ----------------------------------------------- */

const focusTarget = ref(null)

/**
 * Appends to whichever field was last focused, falling back to the subject.
 * Cursor-position insertion would need a ref per field and per block; appending
 * is predictable, and moving a token a few characters is trivial next to
 * remembering what the token was called.
 */
function insertVariable(token) {
  const target = focusTarget.value

  if (target?.kind === 'block' && body.value.blocks[target.index]) {
    const block = body.value.blocks[target.index]
    const field = target.field || 'text'
    block[field] = `${block[field] || ''}${token}`
    return
  }

  if (target?.kind === 'preheader') {
    body.value.preheader = `${body.value.preheader || ''}${token}`
    return
  }

  body.value.subject = `${body.value.subject || ''}${token}`
}

/* --- Import from a template file -------------------------------------- */

const isImportOpen = ref(false)
const importText = ref('')
const importError = ref('')

function openImport() {
  importError.value = ''
  isImportOpen.value = true
}

/**
 * Fills the form from a template file and stops there. Only the editor's own
 * fields are taken (`templateDraft` maps onto BLANK), and nothing is stored:
 * "שמירה" sends the form through the same endpoint and validation as a
 * template typed by hand. A bad paste leaves the form as it was.
 */
function applyImport() {
  let imported
  try {
    imported = parseEmailTemplateJson(importText.value)
  }
  catch (error) {
    importError.value = t(`admin.backoffice.email_templates.import_error_${error?.code || 'not_template'}`)
    return
  }

  if (isDirty.value && !window.confirm(t('admin.backoffice.email_templates.import_replace_confirm'))) return

  Object.assign(draft, cloneDeep(templateDraft(imported)))
  locale.value = draft.default_locale
  tab.value = 'content'
  importText.value = ''
  importError.value = ''
  isImportOpen.value = false
  toast.success(t('admin.backoffice.email_templates.import_done'))
}

/* --- Writes ------------------------------------------------------------ */

function payload() {
  return {
    key: draft.key,
    name: draft.name,
    description: draft.description || null,
    category: draft.category,
    advertising_label_enabled: draft.advertising_label_enabled,
    trigger_key: draft.trigger_key || null,
    body_format: draft.body_format,
    default_locale: draft.default_locale,
    from_name: draft.from_name || null,
    reply_to: draft.reply_to || null,
    content: cloneDeep(draft.content),
  }
}

function fail(error) {
  toast.error(error?.data?.message || t('admin.backoffice.email_templates.save_failed'))
}

function save() {
  const submitted = serialise()
  if (isNew.value) {
    mutations.create
      .mutateAsync(payload())
      .then((created) => {
        commit(created, submitted)
        toast.success(t('admin.backoffice.email_templates.saved'))
        router.replace(`/admin/emails/templates/${created.uuid}`)
      })
      .catch(fail)
    return
  }

  mutations.update
    .mutateAsync({ uuid: uuid.value, ...payload() })
    .then((updated) => {
      commit(updated, submitted)
      toast.success(t('admin.backoffice.email_templates.saved'))
    })
    .catch(fail)
}

function setStatus(status) {
  mutations.updateStatus
    .mutateAsync({ uuid: uuid.value, status })
    .then((updated) => {
      if (!isDirty.value) load(updated)
      toast.success(t('admin.backoffice.email_templates.status_changed'))
    })
    .catch(fail)
}

function destroy() {
  // Journeys and campaigns reference a template by key, so deleting one can
  // stop a live send. Irreversible from here, so ask first.
  const question = t('admin.backoffice.email_templates.confirm_delete', {
    name: record.value?.name || record.value?.key || '',
  })
  if (!window.confirm(question)) return

  mutations.remove
    .mutateAsync(uuid.value)
    .then(() => {
      markClean()
      toast.success(t('admin.backoffice.email_templates.deleted'))
      router.push('/admin/emails/templates')
    })
    .catch(fail)
}

const isHistoryOpen = ref(false)
const isTestOpen = ref(false)
const testEmail = ref('')

function sendTest() {
  mutations.sendTest
    .mutateAsync({ uuid: uuid.value, email: testEmail.value, locale: locale.value })
    .then((result) => {
      result?.sent
        ? toast.success(t('admin.backoffice.email_templates.test_sent'))
        : toast.warning(t('admin.backoffice.email_broadcasts.test_suppressed'))
      isTestOpen.value = false
    })
    .catch(fail)
}

function rollback(version) {
  if (isDirty.value && !window.confirm(t('forms.unsaved_changes_confirm'))) return

  mutations.rollback
    .mutateAsync({ uuid: uuid.value, version })
    .then((updated) => {
      load(updated)
      isHistoryOpen.value = false
      toast.success(t('admin.backoffice.email_templates.restored'))
    })
    .catch(fail)
}

const statusColor = emailTemplateStatusColor

useChildBreadcrumbs(() => [
  { label: t('admin.backoffice.email_templates.title'), to: '/admin/emails/templates' },
  { label: isNew.value ? t('admin.backoffice.email_templates.new') : draft.name || uuid.value },
])
</script>
