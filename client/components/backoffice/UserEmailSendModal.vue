<template>
  <UModal
    :open="open"
    :title="t('admin.backoffice.user_email.title')"
    :ui="{ content: 'sm:max-w-3xl', header: 'pe-12', wrapper: 'min-w-0 flex-1' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #description>
      <span class="inline-flex min-w-0 items-center gap-1.5">
        <span class="truncate">{{ user?.name || t('admin.backoffice.user_email.unnamed') }}</span>
        <span class="text-neutral-400">·</span>
        <!--
          The address is an LTR run inside an RTL panel. Without the isolation
          a trailing dot or a Hebrew name beside it reorders the domain, which
          on this screen means an admin reading the wrong recipient.
        -->
        <bdi
          dir="ltr"
          class="truncate font-mono text-xs"
        >{{ user?.email }}</bdi>
      </span>
    </template>

    <template #body>
      <div
        class="flex flex-col gap-4"
        data-testid="user-email-modal"
      >
        <div
          v-if="isLoading"
          class="flex flex-col gap-3"
        >
          <USkeleton class="h-16 w-full" />
          <USkeleton class="h-10 w-full" />
          <USkeleton class="h-48 w-full" />
        </div>

        <UAlert
          v-else-if="loadError"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.user_email.load_error')"
          data-testid="user-email-load-error"
        >
          <template #actions>
            <UButton
              size="xs"
              color="error"
              variant="soft"
              @click="$emit('reload')"
            >
              {{ t('admin.backoffice.user_email.retry') }}
            </UButton>
          </template>
        </UAlert>

        <template v-else-if="options">
          <!--
            The situation, before anything else. An admin who opens this from a
            row is acting on a guess about why somebody is stuck; this is the
            product's own answer to the same question, and it is the thing that
            makes the rest of the dialog worth trusting.
          -->
          <section
            class="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
            data-testid="user-email-state"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :color="stageColor"
                variant="subtle"
                size="md"
              >
                {{ stageLabel }}
              </UBadge>
              <span
                v-if="stageSince"
                class="text-xs text-neutral-500 dark:text-neutral-400"
              >
                {{ t('admin.backoffice.user_email.stage_since') }}
                <BackofficeTimeAgo :value="stageSince" />
              </span>
              <UBadge
                v-if="options.user?.recovery_paused"
                color="warning"
                variant="subtle"
                size="sm"
                data-testid="user-email-paused-badge"
              >
                {{ t('admin.backoffice.user_email.recovery_paused') }}
              </UBadge>
            </div>

            <p class="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
              {{ scheduleSentence }}
            </p>
          </section>

          <!-- What to send. -->
          <UFormField
            :label="t('admin.backoffice.user_email.template_label')"
            :hint="recommendedHint"
          >
            <USelectMenu
              v-model="selectedTemplateKey"
              :items="templateItems"
              value-key="value"
              :search-input="{ placeholder: t('admin.backoffice.user_email.template_search') }"
              class="w-full"
              data-testid="user-email-template"
            />
          </UFormField>

          <UFormField
            v-if="selectedTemplate?.requires_form"
            :label="t('admin.backoffice.user_email.form_label')"
            :error="formError"
          >
            <USelectMenu
              v-model="selectedFormId"
              :items="formItems"
              value-key="value"
              class="w-full"
              data-testid="user-email-form"
            />
          </UFormField>

          <!--
            Blockers are facts, not warnings: each one is a reason this email
            cannot be rendered truthfully for this person. Shown before the
            preview so nobody reads a rendered message and then discovers it
            will not go.
          -->
          <UAlert
            v-if="blockers.length"
            color="error"
            variant="subtle"
            icon="i-heroicons-no-symbol"
            :title="t('admin.backoffice.user_email.blocked_title')"
            data-testid="user-email-blockers"
          >
            <template #description>
              <ul class="list-inside list-disc space-y-1">
                <li
                  v-for="reason in blockers"
                  :key="reason"
                >
                  {{ reasonText(reason) }}
                </li>
              </ul>
            </template>
          </UAlert>

          <UAlert
            v-else-if="warnings.length"
            color="warning"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            data-testid="user-email-warnings"
          >
            <template #description>
              <ul class="space-y-1">
                <li
                  v-for="reason in warnings"
                  :key="reason"
                >
                  {{ reasonText(reason) }}
                </li>
              </ul>
            </template>
          </UAlert>

          <BackofficeEmailsEmailTemplatePreview
            v-if="!blockers.length"
            :html="preview?.html || ''"
            :subject="preview?.subject || ''"
            :is-fetching="isPreviewing"
            :error="previewError"
            @refresh="refreshPreview"
          />

          <!--
            The consequence, stated in full. A manual send spends a message from
            the same budget the scheduler draws on, so it replaces one rather
            than adding to it — and an admin should know that before clicking,
            not discover it from a customer.
          -->
          <p
            class="text-sm text-neutral-600 dark:text-neutral-300"
            data-testid="user-email-replacement"
          >
            {{ replacementSentence }}
          </p>
        </template>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center gap-2">
        <UButton
          v-if="options"
          size="sm"
          variant="ghost"
          color="neutral"
          :icon="options.user?.recovery_paused ? 'i-heroicons-play' : 'i-heroicons-pause'"
          :loading="isPausing"
          data-testid="user-email-toggle-recovery"
          @click="togglePaused"
        >
          {{ options.user?.recovery_paused
            ? t('admin.backoffice.user_email.resume_recovery')
            : t('admin.backoffice.user_email.pause_recovery') }}
        </UButton>

        <div class="ms-auto flex items-center gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            @click="$emit('update:open', false)"
          >
            {{ t('admin.backoffice.user_email.cancel') }}
          </UButton>
          <UButton
            size="sm"
            color="primary"
            icon="i-heroicons-paper-airplane"
            :loading="isSending"
            :disabled="!canSend"
            data-testid="user-email-send"
            @click="submit"
          >
            {{ t('admin.backoffice.user_email.send') }}
          </UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useBackofficeUserEmailMutations } from '~/composables/query/useBackoffice'
import {
  defaultSelection,
  sendBlockers,
  templateItems as templateItems_,
} from '~/lib/backoffice/user-email'

/**
 * One focused dialog for writing to one stuck person.
 *
 * Deliberately not a composer. The templates are authored in the email editor
 * and reviewed there; what happens here is a choice between messages that
 * already exist, made against a live reading of this person's situation. The
 * dialog's whole job is to be honest before the click: which stage they are in,
 * what the scheduler is about to do anyway, which messages cannot be rendered
 * for them and why, and exactly what this send replaces.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: Object, default: null },
  options: { type: Object, default: null },
  isLoading: { type: Boolean, default: false },
  loadError: { type: [Object, Boolean, String], default: null },
})

const emit = defineEmits(['update:open', 'reload', 'sent'])

const { t } = useI18n()
const { preview: previewMutation, send: sendMutation, setRecoveryPaused } = useBackofficeUserEmailMutations()

const selectedTemplateKey = ref(null)
const selectedFormId = ref(null)
const preview = ref(null)
const previewError = ref(null)
const isPreviewing = ref(false)
const isSending = ref(false)
const isPausing = ref(false)
const formError = ref(null)

/**
 * Minted when the dialog opens and again after a completed send.
 *
 * This is the only thing between a double-click and two emails to a real
 * person. Re-minting after a send is what keeps a deliberate second message
 * possible while an accidental one is not.
 */
const requestKey = ref(null)

function mintRequestKey() {
  requestKey.value = (globalThis.crypto?.randomUUID?.()
    || `${Date.now()}-${Math.random().toString(36).slice(2)}`)
}

const templates = computed(() => props.options?.templates || [])

const selectedTemplate = computed(() =>
  templates.value.find((item) => item.key === selectedTemplateKey.value) || null,
)

const blockers = computed(() => sendBlockers(selectedTemplate.value, selectedFormId.value))

const warnings = computed(() => selectedTemplate.value?.warnings || [])

const templateItems = computed(() => templateItems_(templates.value, { t, reasonText }))

const formItems = computed(() =>
  (props.options?.forms || []).map((form) => ({
    label: form.title || t('admin.backoffice.user_email.untitled_form'),
    value: form.id,
  })),
)

const stageLabel = computed(() =>
  t(`admin.backoffice.user_email.stage.${props.options?.state?.stage || 'unknown'}`),
)

const stageSince = computed(() => props.options?.state?.stage_since || null)

const stageColor = computed(() => ({
  unverified: 'warning',
  no_form: 'info',
  draft_form: 'info',
  published_no_responses: 'primary',
  activated: 'success',
}[props.options?.state?.stage] || 'neutral'))

/**
 * What the scheduler would do if nobody intervened, in a sentence.
 */
const scheduleSentence = computed(() => {
  const schedule = props.options?.schedule
  if (!schedule?.decision) return t('admin.backoffice.user_email.schedule_none')

  if (schedule.decision === 'send') return t('admin.backoffice.user_email.schedule_due')

  return t('admin.backoffice.user_email.schedule_held', {
    reason: reasonText(schedule.reason),
  })
})

const replacementSentence = computed(() => {
  const slot = props.options?.slot
  if (!slot?.replaces_automatic) return t('admin.backoffice.user_email.replaces_nothing')

  return t('admin.backoffice.user_email.replaces_next', {
    ordinal: slot.ordinal,
    allowance: slot.allowance,
    hours: props.options?.policy?.manual_hold_hours ?? 24,
  })
})

const recommendedHint = computed(() => {
  const slot = props.options?.slot
  if (!slot?.purpose_label) return undefined
  return t('admin.backoffice.user_email.purpose_hint', { purpose: slot.purpose_label })
})

const canSend = computed(() =>
  Boolean(selectedTemplate.value) && blockers.value.length === 0 && !isSending.value,
)

function reasonText(reason) {
  if (!reason) return ''
  const key = `admin.backoffice.user_email.reason.${reason}`
  const text = t(key)
  // A reason the copy has not caught up with is shown raw rather than as a
  // dotted i18n path, which tells an operator nothing.
  return text === key ? reason : text
}

function refreshPreview() {
  const template = selectedTemplate.value
  if (!template || !props.user?.id || blockers.value.length) {
    preview.value = null
    return
  }

  isPreviewing.value = true
  previewError.value = null

  previewMutation.mutateAsync({
    userId: props.user.id,
    template_uuid: template.uuid,
    form_id: template.requires_form ? selectedFormId.value : null,
  })
    .then((data) => { preview.value = data })
    .catch((error) => { previewError.value = error })
    .finally(() => { isPreviewing.value = false })
}

function submit() {
  const template = selectedTemplate.value
  if (!canSend.value || !template || !props.user?.id) return

  isSending.value = true
  formError.value = null

  sendMutation.mutateAsync({
    userId: props.user.id,
    template_uuid: template.uuid,
    request_key: requestKey.value,
    expected_template_version: template.version,
    form_id: template.requires_form ? selectedFormId.value : null,
  })
    .then((result) => {
      if (result?.outcome === 'uncertain') {
        useAlert().warning(t('admin.backoffice.user_email.sent_uncertain'))
      } else if (result?.outcome === 'duplicate') {
        useAlert().warning(t('admin.backoffice.user_email.sent_duplicate'))
      } else {
        useAlert().success(t('admin.backoffice.user_email.sent', { email: props.user.email }))
      }
      emit('sent', result)
      emit('update:open', false)
    })
    .catch((error) => {
      const reason = error?.data?.reason
      useAlert().error(reason
        ? t('admin.backoffice.user_email.send_refused', { reason: reasonText(reason) })
        : (error?.data?.message || t('admin.backoffice.user_email.send_error')))
    })
    .finally(() => {
      isSending.value = false
      mintRequestKey()
    })
}

function togglePaused() {
  if (!props.user?.id) return
  const paused = !props.options?.user?.recovery_paused

  isPausing.value = true
  setRecoveryPaused.mutateAsync({ userId: props.user.id, paused })
    .then(() => {
      useAlert().success(paused
        ? t('admin.backoffice.user_email.recovery_paused_done')
        : t('admin.backoffice.user_email.recovery_resumed_done'))
      emit('reload')
    })
    .catch(() => useAlert().error(t('admin.backoffice.user_email.recovery_toggle_error')))
    .finally(() => { isPausing.value = false })
}

// Opening the dialog is what mints the idempotency key and resets the
// selection; reusing either across recipients is how the right email reaches
// the wrong person.
watch(() => props.open, (isOpen) => {
  if (!isOpen) return
  mintRequestKey()
  preview.value = null
  previewError.value = null
  formError.value = null
})

watch(() => props.options, (next) => {
  if (!next) return
  const selection = defaultSelection(next)
  selectedTemplateKey.value = selection.templateKey
  selectedFormId.value = selection.formId
}, { immediate: true })

watch([selectedTemplateKey, selectedFormId], () => refreshPreview())
</script>
