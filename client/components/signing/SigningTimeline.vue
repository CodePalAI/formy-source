<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2">
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-white">
          {{ $t('signing.timeline.title') }}
        </h3>
        <SigningStatusBadge :status="signing.status" />
      </div>

      <div
        v-if="canManage"
        class="flex flex-wrap items-center gap-2"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-arrow-down-tray"
          :loading="busy === 'archive'"
          @click="downloadArchive"
        >
          {{ $t('signing.timeline.download_all') }}
        </UButton>
        <UButton
          v-if="isRunning && submissionVersion"
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-bell-alert"
          :loading="busy === 'remind'"
          :disabled="!!busy || !!versionIssue"
          @click="remind"
        >
          {{ $t('signing.timeline.remind') }}
        </UButton>
        <UButton
          v-if="isPaused && submissionVersion"
          color="primary"
          variant="solid"
          size="xs"
          icon="i-heroicons-paper-airplane"
          :loading="busy === 'resume'"
          :disabled="!!busy || !!versionIssue"
          @click="resume"
        >
          {{ $t('signing.timeline.resume') }}
        </UButton>
        <UButton
          v-if="(isRunning || isPaused) && submissionVersion"
          color="error"
          variant="ghost"
          size="xs"
          icon="i-heroicons-no-symbol"
          :loading="busy === 'cancel'"
          :disabled="!!busy || !!versionIssue"
          @click="confirmCancel"
        >
          {{ $t('signing.timeline.cancel') }}
        </UButton>
      </div>
    </div>

    <UAlert
      v-if="versionIssue"
      color="warning"
      variant="soft"
      :title="$t(`forms.submission_revision.${versionIssue}`)"
      role="alert"
    />

    <!--
      Shown before the timeline, not tucked under it. If the record cannot be
      verified the owner needs to know before they act on the document, not
      after they have printed it and relied on it.
    -->
    <div
      v-if="integrityBroken"
      class="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 dark:border-red-900/80 dark:bg-red-950/40"
      role="alert"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
      />
      <p class="text-xs leading-5 text-red-800 dark:text-red-200">
        {{ integrityMessage }}
      </p>
    </div>

    <ol class="space-y-0">
      <li
        v-for="(entry, index) in entries"
        :key="entry.key"
        class="relative flex gap-3 pb-5 last:pb-0"
      >
        <!--
          The connector uses a logical inset so the timeline runs down the
          correct side in Hebrew without a second stylesheet.
        -->
        <span
          v-if="index < entries.length - 1"
          class="absolute top-6 bottom-0 start-[11px] w-px bg-neutral-200 dark:bg-neutral-700"
          aria-hidden="true"
        />

        <span
          class="relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 bg-white dark:bg-neutral-900"
          :class="entry.ring"
        >
          <UIcon
            :name="entry.icon"
            class="h-3.5 w-3.5"
            :class="entry.tone"
          />
        </span>

        <div class="min-w-0 grow">
          <div class="flex flex-wrap items-baseline gap-x-2">
            <span
              class="text-sm font-medium"
              :class="entry.skipped ? 'text-neutral-500 dark:text-neutral-400' : 'text-neutral-900 dark:text-white'"
            >
              <bdi>{{ entry.title }}</bdi>
            </span>
            <span
              v-if="entry.email"
              class="text-xs text-neutral-500 dark:text-neutral-400"
              dir="ltr"
            >
              {{ entry.email }}
            </span>
            <!--
              Text, not just a tint: the badge is the only sign on this screen
              that two people were sent links at one mailbox, and it has to
              survive a monochrome printout and a screen reader alike.
            -->
            <span
              v-if="entry.sharedEmail"
              class="inline-flex items-center gap-1 self-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
              data-testid="signing-timeline-shared-email"
            >
              <UIcon
                name="i-heroicons-users"
                class="h-3 w-3 shrink-0"
                aria-hidden="true"
              />
              {{ $t('signing.timeline.shared_email') }}
            </span>
          </div>

          <p
            class="mt-0.5 text-xs"
            :class="entry.skipped ? 'text-neutral-500 dark:text-neutral-400' : 'text-neutral-600 dark:text-neutral-300'"
          >
            {{ entry.detail }}
          </p>

          <p
            v-if="entry.statement"
            class="mt-1 text-xs text-neutral-600 dark:text-neutral-300"
            data-testid="signing-timeline-identity-statement"
          >
            {{ $t('signing.timeline.identity_statement') }}
            <bdi class="font-medium text-neutral-800 dark:text-neutral-100">{{ entry.statement.typed_name }}</bdi>
            <template v-if="entry.statement.matches_expected === false">
              · {{ $t('signing.timeline.identity_statement_mismatch') }}
            </template>
          </p>

          <p
            v-if="entry.stamp"
            class="mt-1 inline-flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300"
            data-testid="signing-timeline-stamp"
          >
            <UIcon
              name="i-lucide-stamp"
              class="h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            {{ $t('signing.timeline.signed_over_stamp') }}
          </p>

          <p
            v-if="entry.comment"
            class="mt-1 rounded-md bg-neutral-50 px-2 py-1 text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
          >
            {{ entry.comment }}
          </p>

          <UButton
            v-if="canManage && submissionVersion && entry.reassignable"
            color="neutral"
            variant="link"
            size="xs"
            class="mt-1 px-0"
            :disabled="!!busy || !!versionIssue"
            @click="startReassign(entry.participant)"
          >
            {{ $t('signing.timeline.reassign') }}
          </UButton>
        </div>
      </li>
    </ol>

    <UModal v-model:open="reassignOpen">
      <template #content>
        <div class="p-5 space-y-4">
          <h4 class="text-sm font-semibold text-neutral-900 dark:text-white">
            {{ $t('signing.timeline.reassign_title') }}
          </h4>
          <p class="text-xs text-neutral-600 dark:text-neutral-300">
            {{ $t('signing.timeline.reassign_help') }}
          </p>
          <UFormField
            :label="$t('signing.timeline.reassign_email')"
            :error="reassignError"
          >
            <UInput
              v-model="reassignEmail"
              type="email"
              dir="ltr"
              autofocus
            />
          </UFormField>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              @click="reassignOpen = false"
            >
              {{ $t('common.cancel') }}
            </UButton>
            <UButton
              color="primary"
              size="sm"
              :loading="busy === 'reassign'"
              :disabled="!!busy || !!versionIssue"
              @click="submitReassign"
            >
              {{ $t('signing.timeline.reassign_confirm') }}
            </UButton>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import SigningStatusBadge from './SigningStatusBadge.vue'
import { signingApi } from '~/api/signing'
import { readableServerMessage } from '~/lib/server-message'
import {
  confirmOwnerSubmission,
  ownerSubmissionPayload,
  submissionFailureKind,
  SubmissionVersionError,
} from '~/lib/forms/submission-revision'

/**
 * The chain's audit trail, and the owner's controls over it.
 *
 * Every timestamp we hold is shown, including the moment a link was first
 * opened. That one matters more than it looks: when a manager insists they
 * never received anything, it is the only evidence either way.
 */
const props = defineProps({
  signing: { type: Object, required: true },
  formId: { type: [Number, String], required: true },
  submissionId: { type: [Number, String], required: true },
  submissionVersion: { type: Object, default: null },
  canManage: { type: Boolean, default: false },
})

const emit = defineEmits(['changed'])

const { t, locale } = useI18n()
const alert = useAlert()

const busy = ref(null)
const reassignOpen = ref(false)
const reassignEmail = ref('')
const reassignError = ref('')
const reassignTarget = ref(null)
const reassignVersion = shallowRef(null)
const versionIssue = ref(null)
const blockedVersion = shallowRef(null)
let generation = 0

watch(() => [props.formId, props.submissionId], () => {
  generation += 1
  busy.value = null
  versionIssue.value = null
  blockedVersion.value = null
  reassignOpen.value = false
  reassignTarget.value = null
  reassignVersion.value = null
  reassignError.value = ''
})
watch([() => props.submissionVersion, reassignOpen, busy], () => {
  if (!reassignOpen.value && !busy.value && props.submissionVersion
    && props.submissionVersion !== blockedVersion.value) {
    versionIssue.value = null
  }
})
onBeforeUnmount(() => { generation += 1 })

const isRunning = computed(() => props.signing?.status === 'in_progress')

// Only ever false when the server actually checked and disagreed; a payload
// without an integrity block (an older client, a chain with nothing sealed)
// must not raise an alarm.
const integrityBroken = computed(() => props.signing?.integrity?.intact === false)

// "The record was rewritten" and "the document has changed since it was
// signed" are different accusations, and an owner can only act on the one
// they are actually facing.
const integrityMessage = computed(() =>
  props.signing?.integrity?.reason === 'content_changed'
    ? t('signing.timeline.integrity_content_changed')
    : t('signing.timeline.integrity_broken'),
)

// A paused chain is waiting on the owner, not on a signer. It needs its own
// controls: without them the only visible action was nothing at all, and a
// document sent back for corrections could never be sent out again.
const isPaused = computed(() => props.signing?.status === 'changes_requested')

const STATUS_PRESENTATION = {
  completed: { icon: 'i-heroicons-check', tone: 'text-green-600', ring: 'border-green-500' },
  declined: { icon: 'i-heroicons-x-mark', tone: 'text-red-600', ring: 'border-red-500' },
  changes_requested: { icon: 'i-heroicons-arrow-uturn-left', tone: 'text-blue-600', ring: 'border-blue-500' },
  expired: { icon: 'i-heroicons-exclamation-circle', tone: 'text-amber-600', ring: 'border-amber-500' },
  bounced: { icon: 'i-heroicons-envelope-open', tone: 'text-amber-600', ring: 'border-amber-500' },
  viewed: { icon: 'i-heroicons-eye', tone: 'text-blue-600', ring: 'border-blue-400' },
  notified: { icon: 'i-heroicons-paper-airplane', tone: 'text-blue-600', ring: 'border-blue-300' },
  pending: { icon: 'i-heroicons-clock', tone: 'text-neutral-400', ring: 'border-neutral-300' },
  superseded: { icon: 'i-heroicons-arrow-path', tone: 'text-neutral-400', ring: 'border-neutral-300' },
}

const formatMoment = (value) => {
  if (!value) return null

  return formatDateTime(value, undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const detailFor = (participant) => {
  // A copy recipient is complete the moment the chain reaches them, because
  // it never waits for them. Rendering that as "approved on such a date"
  // would state that they agreed to something they were only sent.
  if (participant.action === 'cc') {
    const sent = formatMoment(participant.invited_at)

    return sent
      ? t('signing.timeline.detail.copied', { at: sent })
      : t('signing.timeline.detail.copy_pending')
  }

  const acted = formatMoment(participant.acted_at)

  if (acted) {
    return t(`signing.timeline.detail.${participant.status}`, { at: acted })
  }

  const viewed = formatMoment(participant.first_viewed_at)

  // "Opened but not answered" is a materially different situation from "never
  // opened", and it is the first thing an owner chasing a document wants.
  if (viewed) return t('signing.timeline.detail.viewed', { at: viewed })

  const invited = formatMoment(participant.invited_at)

  if (invited) return t('signing.timeline.detail.notified', { at: invited })

  return t('signing.timeline.detail.pending')
}

const entries = computed(() => {
  const respondent = {
    key: 'respondent',
    title: t('signing.timeline.respondent'),
    email: null,
    detail: t('signing.timeline.detail.completed', {
      at: formatMoment(props.signing.started_at) || '',
    }),
    comment: null,
    reassignable: false,
    participant: null,
    ...STATUS_PRESENTATION.completed,
  }

  const rest = (props.signing.participants || []).map((participant) => ({
    key: `p-${participant.id}`,
    title: participant.label || participant.name || t('signing.timeline.unnamed'),
    email: participant.email,
    detail: detailFor(participant),
    comment: participant.comment,
    // Mirrors the server: what disqualifies someone is having recorded a
    // decision, not merely being finished. A bounced or expired step recorded
    // nothing, and repairing a wrong address is the whole point of surfacing
    // it in the first place.
    reassignable: !participant.decision
      && participant.status !== 'superseded'
      && participant.action !== 'cc',
    participant,
    sharedEmail: participant.shared_email === true,
    statement: participant.identity_statement || null,
    stamp: participant.stamp || null,
    skipped: false,
    routingOrder: Number(participant.routing_order) || 0,
    ...(participant.action === 'cc'
      ? { icon: 'i-heroicons-envelope', tone: 'text-neutral-500', ring: 'border-neutral-300' }
      : (STATUS_PRESENTATION[participant.status] || STATUS_PRESENTATION.pending)),
  }))

  // Optional steps this round went without, because the answer that would
  // have named their person was blank. Muted, never actionable: there is
  // nobody to remind or reassign, and the row exists only so that "two of
  // four signed" reads as the form working rather than as two lost people.
  const skipped = (props.signing.skipped_steps || []).map((step) => ({
    key: `s-${step.step_id}`,
    title: step.label || t('signing.timeline.unnamed'),
    email: null,
    detail: t('signing.timeline.detail.skipped'),
    comment: null,
    reassignable: false,
    participant: null,
    sharedEmail: false,
    statement: null,
    skipped: true,
    routingOrder: Number(step.routing_order) || 0,
    icon: 'i-heroicons-forward',
    tone: 'text-neutral-400',
    ring: 'border-dashed border-neutral-300',
  }))

  // Stable sort: within one stage, the people who were sent links come
  // before the slots that were left empty.
  const chain = [...rest, ...skipped]
    .map((entry, position) => ({ entry, position }))
    .sort((a, b) => (a.entry.routingOrder - b.entry.routingOrder) || (a.position - b.position))
    .map(({ entry }) => entry)

  return [respondent, ...chain]
})

const captureVersion = () => {
  const base = Object.freeze({ ...props.submissionVersion })
  ownerSubmissionPayload(base)
  if (base.formId !== props.formId || base.submissionId !== props.submissionId) {
    throw new SubmissionVersionError('submission_version_conflict')
  }
  return base
}

const runAction = (name, execute, reviewed = null, onConfirmed = null) => {
  if (busy.value) return Promise.reject(new SubmissionVersionError('submission_version_conflict'))
  const current = generation
  const displayedVersion = props.submissionVersion
  let base
  let request
  try {
    if (versionIssue.value) throw new SubmissionVersionError('submission_version_conflict')
    base = reviewed ?? captureVersion()
    if (base.formId !== props.formId || base.submissionId !== props.submissionId) {
      throw new SubmissionVersionError('submission_version_conflict')
    }
    busy.value = name
    request = execute(base)
  } catch (error) {
    request = Promise.reject(error)
  }
  return request
    .then((response) => {
      confirmOwnerSubmission(response, base)
      if (current === generation) {
        emit('changed')
        const message = { remind: 'reminded', cancel: 'cancelled', resume: 'resumed', reassign: 'reassigned' }[name]
        alert.success(t(`signing.timeline.${message}`))
        onConfirmed?.(response)
      }
      return response
    })
    .catch((error) => {
      if (current === generation) {
        const kind = submissionFailureKind(error)
        if (kind !== 'rejected') {
          blockedVersion.value = displayedVersion
          versionIssue.value = kind
        }
        alert.error(kind !== 'rejected'
          ? t(`forms.submission_revision.${kind}`)
          : readableServerMessage(error, { locale: locale.value }) ?? t('signing.timeline.action_failed'))
        if (kind !== 'rejected') emit('changed')
      }
      throw error
    })
    .finally(() => {
      if (current === generation) busy.value = null
    })
}

const remind = () => {
  runAction('remind', base => signingApi.flow.remind(base.formId, base.submissionId, ownerSubmissionPayload(base)))
    .catch(() => {})
}

/**
 * Every version of the document, as one zip.
 *
 * Deliberately not `emit('changed')` on success: nothing about the chain
 * moved, and refetching the row would blink the whole panel for a download.
 */
const downloadArchive = () => {
  if (import.meta.server || busy.value) return

  const current = generation
  const submissionId = props.submissionId
  busy.value = 'archive'

  signingApi.flow.archive(props.formId, props.submissionId)
    .then((blob) => {
      if (current !== generation) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')

      link.href = url
      link.download = `signing-${submissionId}.zip`
      link.rel = 'nofollow'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      // Revoked on the next tick rather than immediately: Safari cancels a
      // download whose object URL is released before it has started reading.
      setTimeout(() => URL.revokeObjectURL(url), 0)
    })
    .catch((error) => {
      if (current === generation) {
        alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('signing.timeline.archive_failed'))
      }
    })
    .finally(() => {
      if (current === generation) busy.value = null
    })
}

const confirmCancel = () => {
  // Cancelling voids every outstanding link, so it is not something to do by
  // a stray click on a document that is halfway signed.
  let base
  try {
    base = captureVersion()
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    versionIssue.value = 'conflict'
    return
  }
  if (!window.confirm(t('signing.timeline.cancel_confirm'))) return

  runAction('cancel', pinned => signingApi.flow.cancel(pinned.formId, pinned.submissionId, ownerSubmissionPayload(pinned)), base)
    .catch(() => {})
}

const resume = () => {
  runAction('resume', base => signingApi.flow.resume(base.formId, base.submissionId, ownerSubmissionPayload(base)))
    .catch(() => {})
}

const startReassign = (participant) => {
  try {
    reassignVersion.value = captureVersion()
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    versionIssue.value = 'conflict'
    return
  }
  reassignTarget.value = { ...participant }
  reassignEmail.value = participant.email || ''
  reassignError.value = ''
  reassignOpen.value = true
}

const submitReassign = () => {
  if (!reassignEmail.value.trim()) {
    reassignError.value = t('signing.timeline.reassign_required')
    return
  }

  const current = generation
  const reviewed = reassignVersion.value
  runAction(
    'reassign',
    base => signingApi.flow.reassign(base.formId, base.submissionId, reassignTarget.value.id, ownerSubmissionPayload(base, {
      email: reassignEmail.value.trim(),
    })),
    reviewed,
    () => { reassignOpen.value = false },
  )
    .catch((error) => {
      if (current === generation && reviewed === reassignVersion.value) {
        reassignError.value = error?.data?.errors?.email?.[0] || t('signing.timeline.action_failed')
      }
    })
}
</script>
