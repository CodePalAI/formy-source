<template>
  <UModal
    v-model:open="isOpen"
    :title="t(oneForm ? 'studio.ask.title_one' : 'studio.ask.title')"
    :description="t('studio.ask.description')"
    :dismissible="!submitting"
    :close="!submitting"
    :ui="{ content: 'sm:max-w-2xl', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction, onOpenAutoFocus: focusField }"
    @after:leave="returnFocus"
  >
    <template #body>
      <form id="studio-ask-form" class="flex flex-col gap-4" data-testid="studio-ask" @submit.prevent="submit">
        <p class="inline-flex w-fit items-center gap-2 rounded-full bg-brand-50 py-1 pe-3 ps-2 text-sm font-medium text-brand-800 ring-1 ring-inset ring-brand-100">
          <UIcon name="i-heroicons-rectangle-stack" class="h-4 w-4 text-brand-600" aria-hidden="true" />
          {{ scopeLabel }}
        </p>

        <UFormField :label="t('studio.ask.label')" name="instruction" :error="validation">
          <UTextarea
            ref="textarea"
            v-model="instruction"
            :placeholder="t('studio.ask.placeholder')"
            :rows="4"
            :maxrows="10"
            autoresize
            :maxlength="2000"
            :disabled="submitting"
            class="w-full"
            :ui="{ base: 'text-base leading-7' }"
            :dir="fieldDir(instruction)"
            data-testid="studio-ask-input"
            @keydown="onKeydown"
          />
        </UFormField>


        <p class="flex items-start gap-2 rounded-xl bg-ink-50 px-3 py-2.5 text-sm leading-6 text-ink-700">
          <UIcon name="i-heroicons-shield-check" class="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          {{ t(oneForm ? 'studio.ask.safety_one' : 'studio.ask.safety') }}
        </p>

        <p v-if="error" class="text-sm text-red-700" role="alert" data-testid="studio-ask-error">{{ error }}</p>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <span class="hidden text-xs text-ink-500 sm:inline" dir="ltr">{{ t('studio.ask.shortcut') }}</span>
        <div class="ms-auto flex items-center gap-2">
          <UButton color="neutral" variant="ghost" :disabled="submitting" :label="t('studio.ask.cancel')" @click="isOpen = false" />
          <UButton
            type="submit"
            form="studio-ask-form"
            color="primary"
            icon="i-heroicons-sparkles"
            :loading="submitting"
            :label="submitting ? t('studio.ask.submitting') : t('studio.ask.submit')"
            data-testid="studio-ask-submit"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * "כתיבת בקשה" — the free-text request.
 *
 * Nothing is changed here: submitting creates a run whose plan is compiled
 * from the words, and the plan screen is where anything gets approved. The
 * scope is stated above the box so the person typing knows whether they are
 * talking about twelve documents or the whole archive.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { studioApi } from '~/api/studio'
import { ENTERPRISE_USAGE_ROOT } from '~/lib/enterprise/usage-query'
import { normalizeRun } from '~/lib/studio/normalize'
import { count as formatCount, fieldDir } from '~/lib/studio/format'
import { readableServerMessage } from '~/lib/server-message'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

const MIN_LENGTH = 6

const props = defineProps({
  open: { type: Boolean, default: false },
  workspaceId: { type: [String, Number], default: null },
  /**
   * `{ kind: 'selected'|'filtered'|'all'|'document', count, documentIds?, filter? }`;
   * `document`: the one form whose page opened it ("על הטופס הזה").
   */
  scope: { type: Object, required: true },
})

const emit = defineEmits(['update:open', 'created'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const queryClient = useQueryClient()

const instruction = ref('')
const submitting = ref(false)
const error = ref(null)
const validation = ref(null)
const textarea = ref(null)

const isOpen = computed({
  get: () => props.open,
  set: value => emit('update:open', value),
})

// What opened the request gets the focus back once it closes
const returnFocus = useReturnFocus(() => isOpen.value)
watch(isOpen, (open) => {
  if (open) {
    error.value = null
    validation.value = null
  }
})

/** The dialog opens on the request itself, not on its close button. */
function focusField(event) {
  event?.preventDefault?.()
  nextTick(() => textarea.value?.textareaRef?.focus?.())
}


watch(instruction, () => {
  validation.value = null
})

/** One form: its title, scope and promise speak of that form, not of many. */
const oneForm = computed(() => props.scope?.count === 1)

const scopeLabel = computed(() => {
  const count = props.scope?.count ?? 0
  const formatted = formatCount(count, locale.value)
  if (props.scope?.kind === 'document') return t('studio.ask.scope_this')
  if (props.scope?.kind === 'selected') return t('studio.ask.scope_selected', { count: formatted }, count)
  if (props.scope?.kind === 'filtered') return t('studio.ask.scope_filtered', { count: formatted }, count)
  return t('studio.ask.scope_all', { count: formatted }, count)
})

function onKeydown(event) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    submit()
  }
}

function payload() {
  const body = { instruction: instruction.value.trim() }
  if (['selected', 'document'].includes(props.scope?.kind)) body.document_ids = [...(props.scope.documentIds ?? [])]
  if (props.scope?.kind === 'filtered') body.filter = { ...(props.scope.filter ?? {}) }
  return body
}

function submit() {
  if (submitting.value || !props.workspaceId) return
  if (instruction.value.trim().length < MIN_LENGTH) {
    validation.value = t('studio.ask.too_short')
    return
  }

  submitting.value = true
  error.value = null

  studioApi.runs.create(props.workspaceId, payload())
    .then((response) => {
      const run = normalizeRun(response)
      if (!run?.id) throw new Error('missing run id')
      queryClient.invalidateQueries({ queryKey: ['studio', props.workspaceId, 'runs'] })
      // A request is charged once, when it is made.
      queryClient.invalidateQueries({ queryKey: ENTERPRISE_USAGE_ROOT })
      emit('created', run)
      isOpen.value = false
      instruction.value = ''
      return navigateTo({ name: 'studio-runs-id', params: { id: run.id } })
    })
    .catch((cause) => {
      error.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.ask.error')
    })
    .finally(() => {
      submitting.value = false
    })
}
</script>
