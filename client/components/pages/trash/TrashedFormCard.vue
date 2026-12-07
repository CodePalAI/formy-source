<template>
  <!--
    Trash row — mirrors the dashboard `FormCard` visual language (surface
    panel, gradient avatar, calm stat pill) but trades the status spine for a
    leading selection checkbox and a "deleted X ago" temporal chip. There is
    no link overlay: a trashed form isn't navigable, so the whole row is a
    static, selectable list item.
  -->
  <div
    class="formy-trash-card surface-panel relative isolate flex items-center gap-3 overflow-hidden rounded-xl pe-3 ps-4 sm:ps-5 py-3.5 t-default"
    :class="selected ? 'border-brand-300 bg-brand-50/40 shadow-sm' : 'hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-md'"
    :data-testid="`trashed-card-${form.slug}`"
  >
    <!-- Selection checkbox -->
    <UCheckbox
      :model-value="selected"
      :aria-label="$t('dashboard.bulk.select_form', { title: form.title })"
      data-testid="trashed-select"
      @update:model-value="$emit('update:selected', $event)"
    />

    <!-- Title + meta -->
    <div class="flex min-w-0 flex-1 items-center gap-2.5">
      <span
        class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white shadow-sm grayscale-[35%]"
        :style="avatarStyle"
        aria-hidden="true"
      >{{ formInitial }}</span>
      <div class="min-w-0">
        <p class="truncate font-semibold text-ink-900"><bdi>{{ form.title }}</bdi></p>
        <p
          v-if="form.deleted_at"
          class="mt-0.5 flex items-center gap-1 text-xs text-ink-400"
          :title="exactDeletedAt"
        >
          <UIcon name="i-heroicons-clock" class="h-3.5 w-3.5" />
          <bdi>{{ $t('dashboard.trash.deleted_relative', { time: relativeDeletedAt }) }}</bdi>
        </p>
      </div>
    </div>

    <!-- Stats cluster -->
    <div class="hidden sm:flex flex-shrink-0 items-center gap-2.5 rounded-lg bg-ink-50/70 px-2.5 py-1 ring-1 ring-ink-100/70">
      <div
        class="flex items-center gap-1 text-xs font-medium text-ink-600"
        :title="$t('dashboard.form_card.views_title')"
      >
        <UIcon name="i-heroicons-eye" class="h-4 w-4 text-ink-400" />
        <bdi class="tabular-nums">{{ formatNumber(form.views_count) }}</bdi>
      </div>
      <span class="h-3.5 w-px bg-ink-200/70" aria-hidden="true" />
      <div
        class="flex items-center gap-1 text-xs font-medium text-ink-600"
        :title="$t('dashboard.form_card.submissions_title')"
      >
        <UIcon name="i-heroicons-inbox-arrow-down" class="h-4 w-4 text-ink-400" />
        <bdi class="tabular-nums">{{ formatNumber(form.submissions_count) }}</bdi>
      </div>
    </div>

    <!-- Actions -->
    <div class="flex flex-shrink-0 items-center gap-2 text-sm">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-uturn-left"
        :label="$t('dashboard.trash.restore')"
        :loading="isRestoring"
        :disabled="isRestoring || isForceDeleting"
        data-testid="trashed-restore-btn"
        @click="restore"
      />
      <UButton
        color="error"
        variant="ghost"
        size="sm"
        icon="i-heroicons-trash"
        :aria-label="$t('dashboard.trash.delete_forever')"
        :loading="isForceDeleting"
        :disabled="isRestoring || isForceDeleting"
        data-testid="trashed-force-delete-btn"
        @click="confirmForceDelete"
      />
    </div>
  </div>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
import { computed } from 'vue'
import { formatNumber } from '~/lib/utils.js'
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { useSignedAllowanceConsequence, useSignedAllowanceToasts } from '~/composables/useSignedAllowance'

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  selected: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['restored', 'force-deleted', 'force-delete-requested', 'update:selected'])

const { t, locale } = useI18n()
const alert = useAlert()

const { mutateAsync: restoreMutation, isPending: isRestoring } = useRestoreFormMutation()
const { mutateAsync: forceDeleteMutation, isPending: isForceDeleting } = useForceDeleteFormMutation()
const { current: currentWorkspace, workspaces } = useCurrentWorkspace()
const { announce: announceSignedAllowance } = useSignedAllowanceToasts()
const { notePublished } = useSignedAllowanceConsequence()

// Deterministic gradient avatar (muted for the trash surface so rows read as
// "archived"). Curated hex palettes applied inline keep them safelist-proof.
const AVATAR_PALETTES = [
  ['#2563eb', '#06b6d4'],
  ['#7c3aed', '#d946ef'],
  ['#059669', '#14b8a6'],
  ['#f59e0b', '#f97316'],
  ['#e11d48', '#ec4899'],
  ['#0ea5e9', '#6366f1'],
]

function hashString(value) {
  const str = String(value || '')
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0
  }
  return hash
}

const formInitial = computed(() => {
  const title = (props.form?.title || '').trim()
  return title ? Array.from(title)[0].toUpperCase() : '?'
})

const avatarStyle = computed(() => {
  const seed = props.form?.title || props.form?.slug || ''
  const [from, to] = AVATAR_PALETTES[hashString(seed) % AVATAR_PALETTES.length]
  return { backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }
})

// Localized relative "deleted X ago" using Intl.RelativeTimeFormat so the
// copy reads naturally in Hebrew ("אתמול" / "לפני 3 ימים") without depending
// on the API's app-locale `diffForHumans`. Tiers day → week → month so the
// label stays compact as rows age.
const relativeDeletedAt = computed(() => {
  const raw = props.form?.deleted_at
  if (!raw) return ''
  const then = parseTimestamp(raw)
  if (!then) return ''
  const days = Math.max(0, Math.round((Date.now() - then.getTime()) / 86400000))
  try {
    const rtf = new Intl.RelativeTimeFormat(locale?.value || 'he-IL', { numeric: 'auto' })
    if (days < 7) return rtf.format(-days, 'day')
    if (days < 30) return rtf.format(-Math.round(days / 7), 'week')
    return rtf.format(-Math.round(days / 30), 'month')
  } catch {
    return ''
  }
})

const exactDeletedAt = computed(() => {
  const raw = props.form?.deleted_at
  const date = parseTimestamp(raw)
  if (!date) return ''
  try {
    return new Intl.DateTimeFormat(locale?.value || 'he-IL', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date)
  } catch {
    return String(raw)
  }
})

const restore = async () => {
  try {
    const data = await restoreMutation({ slug: props.form.slug, expectedRevision: props.form.definition_revision })
    // A live signature form back from the trash is live again without anyone
    // pressing publish: the toast says so, with the account's signed
    // documents and, when they run low, the next step.
    const announced = Boolean(data?.signed_allowance) && announceSignedAllowance({
      payload: data.signed_allowance,
      workspace: formPlanWorkspace(props.form, currentWorkspace.value, workspaces?.value || []),
      surface: 'trash_restore',
      action: 'restore',
      successTitle: t('dashboard.toasts.restored'),
    })
    if (announced) notePublished(props.form.id)
    else alert.success(t('dashboard.toasts.restored'))
    emit('restored', props.form)
  } catch (error) {
    // Plan-limit hard block: the restore mutation's onError already routed
    // the payload through the shared upgrade modal handler. Suppress the
    // generic Hebrew error toast so it doesn't stack on top.
    if (isPlanLimitError(error)) return
    alert.error(t('dashboard.toasts.error'))
  }
}

const confirmForceDelete = () => {
  // Delegate the confirmation UX to the parent page so the modal can stay
  // localized and host the shared confirmation pattern. Parent calls
  // `.mutateAsync` on us via the emitted event OR performs the delete
  // itself and emits `force-deleted` on success.
  emit('force-delete-requested', props.form)
}

// Expose an imperative `performForceDelete` for parents that want to drive
// the mutation from a confirm dialog directly.
defineExpose({
  performForceDelete: async () => {
    try {
      await forceDeleteMutation({ slug: props.form.slug, expectedRevision: props.form.definition_revision })
      alert.success(t('dashboard.toasts.force_deleted'))
      emit('force-deleted', props.form)
    } catch {
      alert.error(t('dashboard.toasts.error'))
    }
  },
})
</script>

<style scoped>
.formy-trash-card {
  border: 1px solid rgba(198, 212, 229, 0.7);
  transition-property: transform, box-shadow, border-color, background-color;
}
</style>
