<template>
  <div
    class="surface-panel-soft grid grid-cols-12 items-center gap-3 rounded-xl border border-ink-100/90 px-4 py-3 t-default hover:-translate-y-0.5 hover:border-brand-200/70 hover:shadow-md"
    :dir="direction"
  >
    <!-- Name + inline rename pencil (col 1-3) -->
    <div class="col-span-12 lg:col-span-3 flex items-center gap-2 min-w-0">
      <UIcon name="i-heroicons-document-text" class="h-5 w-5 text-ink-400 flex-shrink-0" />
      <span class="font-medium text-ink-900 truncate">{{ form.title }}</span>
      <button
        type="button"
        class="text-ink-500 hover:text-brand-600 t-fast flex-shrink-0"
        :aria-label="t('dashboard.form_row.actions.rename')"
        @click="$emit('rename', form)"
      >
        <UIcon name="i-heroicons-pencil-square" class="h-4 w-4" />
      </button>
    </div>

    <!-- Type badge -->
    <div class="col-span-4 lg:col-span-2">
      <span
        class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium"
        :class="form.is_single_step
          ? 'border-brand-200 text-brand-700 bg-brand-50/70'
          : 'border-accent-200 text-accent-700 bg-accent-50/80'"
      >
        {{ t(form.is_single_step ? 'dashboard.form_row.presentation.single_step' : 'dashboard.form_row.presentation.multi_step') }}
      </span>
    </div>

    <!-- Publish toggle -->
    <div class="col-span-3 lg:col-span-1 flex items-center">
      <USwitch
        :model-value="form.visibility === 'public'"
        :loading="togglingPublish"
        :aria-label="form.visibility === 'public' ? t('dashboard.form_row.actions.unpublish') : t('dashboard.form_row.actions.publish')"
        color="primary"
        @update:model-value="onToggle"
      />
    </div>

    <!-- Submissions count -->
    <div
      class="col-span-2 lg:col-span-1 flex items-center gap-1 text-sm text-ink-700"
      :title="getSubmissionsTitle(form.submissions_count ?? 0)"
    >
      <UIcon name="i-heroicons-user" class="h-4 w-4 text-ink-400" />
      <span>{{ form.submissions_count ?? 0 }}</span>
    </div>

    <!-- Created date -->
    <div class="col-span-3 lg:col-span-2 text-sm text-ink-700">
      <span class="inline-block" style="direction: ltr; unicode-bidi: isolate;">
        {{ formatHeDateTime(form.created_at) }}
      </span>
    </div>

    <!-- Published date -->
    <div class="col-span-4 lg:col-span-2 text-sm text-ink-700">
      <span v-if="form.published_at" class="inline-block" style="direction: ltr; unicode-bidi: isolate;">
        {{ formatHeDateTime(form.published_at) }}
      </span>
      <span v-else class="text-ink-500">—</span>
    </div>

    <!-- Action cluster -->
    <div class="col-span-12 lg:col-span-1 flex items-center justify-end gap-1">
      <!-- A draft's link opens "form unavailable": offer publishing instead
           of a copy button that can only warn. -->
      <button
        v-if="form.visibility === 'draft'"
        type="button"
        class="rounded-md p-1.5 text-brand-600 t-fast hover:bg-brand-50/70 hover:text-brand-700 disabled:opacity-60"
        :aria-label="t('dashboard.form_card.publish_label', { title: form.title })"
        :title="t('dashboard.form_card.publish_hint')"
        :disabled="togglingPublish"
        data-testid="form-row-publish"
        @click="onToggle(true)"
      >
        <UIcon name="i-heroicons-rocket-launch" class="h-4 w-4" />
      </button>
      <button
        v-else
        type="button"
        class="rounded-md p-1.5 text-ink-500 t-fast hover:bg-brand-50/70 hover:text-brand-600"
        :aria-label="t('dashboard.form_card.menu.share')"
        data-testid="form-row-share"
        @click="onShare"
      >
        <UIcon name="i-heroicons-share" class="h-4 w-4" />
      </button>
      <button
        type="button"
        class="rounded-md p-1.5 text-ink-500 t-fast hover:bg-brand-50/70 hover:text-brand-600"
        :aria-label="canShare ? t('dashboard.form_card.menu.view_live') : t('dashboard.form_row.actions.view_live_unavailable')"
        @click="onOpenLive"
      >
        <UIcon name="i-heroicons-eye" class="h-4 w-4" />
      </button>
      <NuxtLink
        :to="{ name: 'forms-slug-edit', params: { slug: form.slug } }"
        class="rounded-md p-1.5 text-ink-500 t-fast hover:bg-brand-50/70 hover:text-brand-600"
        :aria-label="t('dashboard.form_row.actions.edit')"
      >
        <UIcon name="i-heroicons-pencil" class="h-4 w-4" />
      </NuxtLink>
      <button
        type="button"
        class="rounded-md p-1.5 text-ink-500 t-fast hover:bg-brand-50/70 hover:text-brand-600"
        :aria-label="t('dashboard.form_card.menu.duplicate')"
        :disabled="duplicating"
        @click="$emit('duplicate', form)"
      >
        <UIcon name="i-heroicons-document-duplicate" class="h-4 w-4" />
      </button>
      <button
        type="button"
        class="rounded-md p-1.5 text-ink-500 t-fast hover:bg-red-50 hover:text-red-600"
        :aria-label="t('dashboard.form_card.menu.trash')"
        @click="$emit('delete', form)"
      >
        <UIcon name="i-heroicons-trash" class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'
import { formatHeDateTime } from '~/lib/formatDate'
import { useAppDirection } from '~/composables/useAppDirection'
import { isFormShareable } from '~/lib/forms/shareability'

const props = defineProps({
  form: { type: Object, required: true },
  togglingPublish: { type: Boolean, default: false },
  duplicating: { type: Boolean, default: false },
})

const emit = defineEmits(['rename', 'toggle-publish', 'duplicate', 'delete', 'shared'])

const { direction } = useAppDirection()
const { t } = useI18n()
const toast = useToast()
const { copy } = useClipboard()
const canShare = computed(() => isFormShareable(props.form))

function getSubmissionsTitle(count) {
  if (count === 0) {
    return t('dashboard.form_row.submissions.zero')
  }

  if (count === 1) {
    return t('dashboard.form_row.submissions.one')
  }

  return t('dashboard.form_row.submissions.many', { count })
}

function onToggle(next) {
  emit('toggle-publish', {
    id: props.form.id,
    visibility: next ? 'public' : 'draft',
  })
}

async function onShare() {
  if (props.form.visibility === 'draft') {
    toast.add({ title: t('dashboard.form_card.draft_warning'), color: 'warning' })
    return
  }

  if (!canShare.value) {
    toast.add({ title: t('dashboard.form_row.toasts.share_link_missing'), color: 'warning' })
    return
  }

  await copy(props.form.share_url)
  toast.add({ title: t('dashboard.form_card.copied_toast'), color: 'success' })
  emit('shared', props.form)
}

function onOpenLive() {
  if (props.form.visibility === 'draft') {
    toast.add({ title: t('dashboard.form_card.draft_warning'), color: 'warning' })
    return
  }

  if (!canShare.value) {
    toast.add({ title: t('dashboard.form_row.toasts.share_link_missing'), color: 'warning' })
    return
  }

  window.open(props.form.share_url, '_blank', 'noopener,noreferrer')
}
</script>
