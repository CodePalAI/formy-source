<template>
  <!--
    Folder filter — a compact dropdown so any number of folders collapses into
    a single control instead of a wrapping chip wall. The trigger reflects the
    active folder (colour dot + name); the panel lets you switch folders and
    manage them inline (rename / delete / create).
  -->
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <button
      data-testid="dashboard-folder-filter"
      type="button"
      class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1"
      :class="activeFolder
        ? 'border-brand-300 bg-brand-50 text-brand-700'
        : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:bg-ink-50'"
    >
      <span
        v-if="activeFolder"
        class="h-2.5 w-2.5 rounded-full"
        :class="dotClass(activeFolder.color)"
        aria-hidden="true"
      />
      <UIcon v-else name="i-heroicons-folder" class="h-4 w-4" />
      <span class="max-w-[9rem] truncate">{{ activeFolder ? activeFolder.name : $t('dashboard.folders.label') }}</span>
      <UIcon name="i-heroicons-chevron-down" class="h-3.5 w-3.5 opacity-60" />
    </button>

    <template #content>
      <div class="w-64 p-1.5">
        <!-- All forms (clears the folder scope) -->
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm t-fast"
          :class="modelValue === null ? 'bg-brand-50 text-brand-700' : 'text-ink-700 hover:bg-ink-50'"
          @click="selectFolder(null)"
        >
          <UIcon name="i-heroicons-squares-2x2" class="h-4 w-4" />
          <span class="flex-1 text-start">{{ $t('dashboard.folders.all_forms') }}</span>
          <UIcon v-if="modelValue === null" name="i-heroicons-check" class="h-4 w-4 text-brand-600" />
        </button>

        <div v-if="folders.length" class="my-1 h-px bg-ink-100" aria-hidden="true" />

        <!-- Folder rows -->
        <div
          v-for="folder in folders"
          :key="folder.id"
          class="group flex items-center rounded-md t-fast"
          :class="modelValue === folder.id ? 'bg-brand-50' : 'hover:bg-ink-50'"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-sm"
            :class="modelValue === folder.id ? 'text-brand-700' : 'text-ink-700'"
            @click="selectFolder(folder.id)"
          >
            <span class="h-2.5 w-2.5 flex-shrink-0 rounded-full" :class="dotClass(folder.color)" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-start"><bdi>{{ folder.name }}</bdi></span>
            <span class="flex-shrink-0 text-xs text-ink-500 tabular-nums">{{ folder.forms_count ?? 0 }}</span>
            <UIcon v-if="modelValue === folder.id" name="i-heroicons-check" class="h-4 w-4 flex-shrink-0 text-brand-600" />
          </button>
          <div v-if="canManage && !readonly" class="folder-actions flex shrink-0 items-center gap-0.5 pe-1.5 t-fast">
            <button
              type="button"
              class="flex h-8 w-8 items-center justify-center rounded text-ink-500 t-fast hover:bg-ink-100 hover:text-ink-700"
              :aria-label="$t('dashboard.folders.rename')"
              @click="openEdit(folder)"
            >
              <UIcon name="i-heroicons-pencil-square" class="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              class="flex h-8 w-8 items-center justify-center rounded text-ink-500 t-fast hover:bg-red-50 hover:text-red-600"
              :aria-label="$t('dashboard.folders.delete')"
              :disabled="removeMutation.isPending.value"
              @click="confirmDelete(folder)"
            >
              <UIcon name="i-heroicons-trash" class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div v-if="canManage && !readonly" class="my-1 h-px bg-ink-100" aria-hidden="true" />

        <!-- New folder -->
        <button
          v-if="canManage && !readonly"
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-brand-600 t-fast hover:bg-brand-50"
          @click="openCreate"
        >
          <UIcon name="i-heroicons-plus" class="h-4 w-4" />
          {{ $t('dashboard.folders.new') }}
        </button>
      </div>
    </template>
  </UPopover>

  <CreateFolderModal
    v-if="canManage && !readonly"
    v-model="modalOpen"
    :workspace-id="workspaceId"
    :folder="editingFolder"
  />
</template>

<script setup>
import { computed, onBeforeUnmount, ref, toRef } from 'vue'
import CreateFolderModal from '~/components/pages/home/CreateFolderModal.vue'
import { useFolders } from '~/composables/query/useFolders'

const props = defineProps({
  folders: { type: Array, default: () => [] },
  modelValue: { type: [Number, String, null], default: null },
  workspaceId: { type: [Number, String, null], default: null },
  canManage: { type: Boolean, default: true },
  readonly: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const { success: successToast, error: errorToast } = useAlert()
const { remove } = useFolders(toRef(props, 'workspaceId'), { enabled: false })
const removeMutation = remove()

const open = ref(false)
const modalOpen = ref(false)
const editingFolder = ref(null)
let active = true
onBeforeUnmount(() => { active = false })

const activeFolder = computed(() =>
  props.modelValue === null
    ? null
    : props.folders.find((folder) => folder.id === props.modelValue) ?? null
)

function selectFolder(id) {
  emit('update:modelValue', id)
  open.value = false
}

function openCreate() {
  editingFolder.value = null
  open.value = false
  modalOpen.value = true
}
function openEdit(folder) {
  editingFolder.value = folder
  open.value = false
  modalOpen.value = true
}

function confirmDelete(folder) {
  const workspaceId = props.workspaceId
  open.value = false
  useAlert().confirm(
    t('dashboard.folders.delete_confirm', { name: folder.name }),
    () => {
      if (!active || workspaceId !== props.workspaceId || !props.canManage || props.readonly) {
        errorToast(t('dashboard.folders.delete_error'))
        return
      }
      removeMutation.mutate(
        { id: folder.id },
        {
          onSuccess: () => {
            successToast(t('dashboard.folders.deleted'))
            if (active && workspaceId === props.workspaceId && props.modelValue === folder.id) emit('update:modelValue', null)
          },
          onError: () => errorToast(t('dashboard.folders.delete_error')),
        }
      )
    },
    () => {},
    10000,
    {
      successLabel: t('dashboard.folders.delete'),
      failureLabel: t('dashboard.folders.cancel'),
      title: t('dashboard.folders.delete_title'),
    }
  )
}

function dotClass(color) {
  const map = {
    brand: 'bg-brand-500',
    accent: 'bg-accent-500',
    amber: 'bg-amber-500',
    emerald: 'bg-emerald-500',
    rose: 'bg-rose-500',
    violet: 'bg-violet-500',
    slate: 'bg-slate-400',
  }
  return map[color] ?? 'bg-brand-500'
}
</script>

<style scoped>
@media (hover: hover) and (pointer: fine) {
  .folder-actions { opacity: 0; }
  .group:hover .folder-actions,
  .folder-actions:focus-within { opacity: 1; }
}
</style>
