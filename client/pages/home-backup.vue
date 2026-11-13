<template>
  <div>
    <DashboardHeader />

    <DashboardToolbar
      :search="search"
      :model-value-tab="statusTab"
      :counts="counts"
      @update:search="search = $event"
      @update:tab="statusTab = $event"
    />

    <div class="max-w-7xl mx-auto px-4 py-6">
      <div
        class="mb-4 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        role="note"
      >
        <UIcon name="i-heroicons-archive-box" class="h-4 w-4 flex-shrink-0" />
        <span>זהו דאשבורד גיבוי (MVP). הדאשבורד החדש זמין בכתובת <NuxtLink to="/home" class="font-medium underline">/home</NuxtLink>.</span>
      </div>

      <ClientOnly>
        <DashboardFormTable
          :forms="forms"
          :loading="isLoading"
          :loading-more="isFetchingNextPage"
          :status="statusTab"
          :pending-toggle-id="pendingToggleId"
          :pending-duplicate-id="pendingDuplicateId"
          @rename="openRename"
          @toggle-publish="onTogglePublish"
          @duplicate="onDuplicate"
          @delete="onDelete"
        />

        <div
          v-if="hasNextPage && !isFetchingNextPage"
          class="flex justify-center mt-4"
        >
          <UButton
            color="neutral"
            variant="soft"
            label="טען עוד"
            @click="fetchNextPage()"
          />
        </div>

        <template #fallback>
          <div class="flex flex-col gap-2">
            <div v-for="n in 4" :key="n" class="h-14 bg-neutral-100 animate-pulse rounded-md" />
          </div>
        </template>
      </ClientOnly>
    </div>

    <RenameFormModal
      v-model="renameOpen"
      :form="renameTarget"
      :loading="renameMutation.isPending.value"
      :error-message="renameError"
      @submit="onRenameSubmit"
    />

    <UModal
      v-model:open="confirmDeleteOpen"
      :ui="{ content: 'sm:max-w-md' }"
    >
      <template #header>
        <h2 class="text-lg font-semibold">מחיקת טופס</h2>
      </template>
      <template #body>
        <p class="text-sm text-neutral-700">
          האם למחוק את <strong>{{ deleteTarget?.title }}</strong>? פעולה זו אינה ניתנת לביטול.
        </p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="outline" @click="confirmDeleteOpen = false">
            ביטול
          </UButton>
          <UButton
            color="error"
            :loading="deleteMutation.isPending.value"
            @click="confirmDelete"
          >
            מחק
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { refDebounced } from '@vueuse/core'
import DashboardHeader from '~/components/dashboard/mvp/DashboardHeader.vue'
import DashboardToolbar from '~/components/dashboard/mvp/DashboardToolbar.vue'
import DashboardFormTable from '~/components/dashboard/mvp/DashboardFormTable.vue'
import RenameFormModal from '~/components/dashboard/mvp/RenameFormModal.vue'
import { useDashboardForms } from '~/composables/query/forms/useDashboardForms'
import { useForms } from '~/composables/query/forms/useForms'
import { integrationNameList } from '~/lib/integrations/records'
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { useSignedAllowanceToasts, useSignedPublishGuard } from '~/composables/useSignedAllowance'

// Formy: Phase 1 backup of the MVP dashboard. This page is a byte-for-byte
// behavioral mirror of `pages/home.vue` (as of the Hebrew dashboard revamp)
// kept at `/home-backup` so operators can compare the old MVP table UI against
// the new OpnForm-parity dashboard that will replace `/home` in Phase 4.
// Intentional drifts from home.vue:
//   1. SEO title/description mark the page as a backup.
//   2. A non-interactive banner labels the page and points back to /home.
// Everything else — layout, middleware, components, composables, mutations,
// toast copy — matches home.vue exactly so the two routes share the same
// tanstack-query cache and produce identical behavior.
definePageMeta({
  middleware: ['auth'],
  layout: 'mvp-dashboard',
})

useOpnSeoMeta({
  title: 'דאשבורד גיבוי — הטפסים שלי',
  description: 'גרסת גיבוי של הדאשבורד. ניהול טפסים: צור, ערוך, פרסם ושתף.',
  // Private, auth-gated backup dashboard — keep it out of the index.
  noindex: true,
})

const toast = useToast()
const { t } = useI18n()

// State
const search = ref('')
const debouncedSearch = refDebounced(search, 300)
const statusTab = ref('all')

// Data
const {
  forms,
  counts,
  isLoading,
  isFetchingNextPage,
  hasNextPage,
  fetchNextPage,
} = useDashboardForms({
  search: debouncedSearch,
  status: statusTab,
  enabled: computed(() => import.meta.client),
})

// Mutations
const formsApiHook = useForms()
const renameMutation = formsApiHook.rename()
const togglePublishMutation = formsApiHook.togglePublish()
const duplicateMutation = formsApiHook.duplicate()
const deleteMutation = formsApiHook.remove()

// Rename modal
const renameOpen = ref(false)
const renameTarget = ref(null)
const renameError = ref('')

function openRename(form) {
  renameTarget.value = form
  renameError.value = ''
  renameOpen.value = true
}

function onRenameSubmit({ id, title, expectedRevision }) {
  renameError.value = ''
  renameMutation.mutate(
    { id, title, expectedRevision },
    {
      onSuccess: () => {
        renameOpen.value = false
        toast.add({ title: 'שם הטופס עודכן', color: 'success' })
      },
      onError: (err) => {
        renameError.value = err?.data?.message || 'שמירה נכשלה'
      },
    }
  )
}

// Publish toggle
const pendingToggleId = computed(() =>
  togglePublishMutation.isPending.value ? togglePublishMutation.variables.value?.id ?? null : null
)
const { current: currentWorkspace, workspaces } = useCurrentWorkspace()
const { confirmPublish } = useSignedPublishGuard()
const { announce: announceSignedAllowance } = useSignedAllowanceToasts()

function onTogglePublish(payload) {
  const form = forms.value.find(form => form.id === payload.id)
  const run = () => togglePublishMutation.mutate({ ...payload, expectedRevision: form?.definition_revision }, {
    onError: () => {
      toast.add({ title: 'שינוי הפרסום נכשל', color: 'error' })
    },
  })
  if (payload.visibility !== 'public' || !form) return run()
  // A signature form asks about the account's signed documents first, as
  // publishing from /home does; "publish anyway" always publishes.
  return confirmPublish({
    form,
    workspace: formPlanWorkspace(form, currentWorkspace.value, workspaces?.value || []),
    surface: 'dashboard_backup',
  }).then((decision) => {
    if (decision === 'publish') run()
  })
}

// Duplicate
const pendingDuplicateId = computed(() =>
  duplicateMutation.isPending.value ? duplicateMutation.variables.value?.id ?? null : null
)

function onDuplicate(form) {
  duplicateMutation.mutate({ id: form.id, expectedRevision: form.definition_revision }, {
    onSuccess: (data) => {
      // A copy of a live signature form is live too: the summary says so,
      // with the account's signed documents, as the main dashboard does.
      const announced = Boolean(data?.signed_allowance) && announceSignedAllowance({
        payload: data.signed_allowance,
        workspace: formPlanWorkspace(form, currentWorkspace.value, workspaces?.value || []),
        surface: 'dashboard_backup',
        action: 'duplicate',
        successTitle: t('dashboard.toasts.duplicated'),
      })
      if (!announced) toast.add({ title: t('dashboard.toasts.duplicated'), color: 'success' })
      notifyIntegrationCopyOutcome(data?.integration_copy_notice)
    },
    onError: () => {
      toast.add({ title: 'שכפול הטופס נכשל', color: 'error' })
    },
  })
}

/**
 * Same contract as the main dashboard's ExtraMenu: the backend reports which
 * integrations it left behind or switched off, and staying quiet about it
 * would read as "everything came across". This route duplicates forms too, so
 * it has to say so too.
 */
function notifyIntegrationCopyOutcome(notice) {
  if (!notice) return

  const skipped = integrationNameList(notice.skipped)
  const deactivated = integrationNameList(notice.deactivated)

  const lines = []
  if (skipped) {
    lines.push(t('dashboard.toasts.duplicate_integrations_skipped', { integrations: skipped }))
  }
  if (deactivated) {
    lines.push(t('dashboard.toasts.duplicate_integrations_deactivated', { integrations: deactivated }))
  }
  if (!lines.length) return

  toast.add({
    title: t('common.warning'),
    description: lines.join(' '),
    color: 'warning',
    icon: 'i-heroicons-exclamation-triangle',
    duration: 10000,
  })
}

// Delete
const confirmDeleteOpen = ref(false)
const deleteTarget = ref(null)

function onDelete(form) {
  deleteTarget.value = form
  confirmDeleteOpen.value = true
}

function confirmDelete() {
  if (!deleteTarget.value) return
  deleteMutation.mutate({ id: deleteTarget.value.id, expectedRevision: deleteTarget.value.definition_revision }, {
    onSuccess: () => {
      confirmDeleteOpen.value = false
      toast.add({ title: 'הטופס נמחק', color: 'success' })
    },
    onError: () => {
      toast.add({ title: 'מחיקת הטופס נכשלה', color: 'error' })
    },
  })
}
</script>
