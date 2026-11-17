<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('contacts.groups_modal.title')"
    :description="$t('contacts.groups_modal.subtitle')"
  >
    <template #body>
      <form
        class="flex flex-col gap-2 sm:flex-row"
        @submit.prevent="createGroup"
      >
        <UInput
          v-model="newName"
          :dir="fieldDir(newName)"
          class="flex-1"
          :placeholder="$t('contacts.groups_modal.new_placeholder')"
          :aria-label="$t('contacts.groups_modal.new_placeholder')"
          data-testid="group-name"
        />
        <UButton
          type="submit"
          color="primary"
          icon="i-heroicons-plus"
          :loading="creating"
          :disabled="!newName.trim()"
          :label="$t('contacts.groups_modal.create')"
          data-testid="group-create"
        />
      </form>

      <p
        v-if="createError"
        class="mt-2 text-sm text-red-600"
        role="alert"
      >
        {{ createError }}
      </p>

      <div class="mt-5">
        <p
          v-if="!groups.length"
          class="rounded-lg border border-dashed border-neutral-300 py-8 text-center text-sm text-ink-500 dark:border-neutral-600"
        >
          {{ $t('contacts.groups_modal.empty') }}
        </p>

        <ul
          v-else
          class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-700"
        >
          <li
            v-for="group in groups"
            :key="group.id"
            class="flex items-center gap-2 px-3 py-2"
          >
            <template v-if="editingId === group.id">
              <UInput
                v-model="editingName"
                :dir="fieldDir(editingName)"
                class="flex-1"
                :aria-label="$t('contacts.groups_modal.rename_aria', { name: group.name })"
                autofocus
                @keyup.enter="saveRename(group)"
                @keyup.esc="editingId = null"
              />
              <UButton
                color="primary"
                variant="subtle"
                size="xs"
                icon="i-heroicons-check"
                :loading="renaming"
                :aria-label="$t('contacts.save')"
                @click="saveRename(group)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-heroicons-x-mark"
                :aria-label="$t('contacts.cancel')"
                @click="editingId = null"
              />
            </template>

            <template v-else>
              <UIcon
                name="i-heroicons-rectangle-stack"
                class="size-4 shrink-0 text-ink-400"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate text-sm text-ink-800">{{ group.name }}</span>
              <UBadge
                color="neutral"
                variant="subtle"
                size="sm"
                :label="String(group.contacts_count ?? 0)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-heroicons-pencil-square"
                :aria-label="$t('contacts.groups_modal.rename_aria', { name: group.name })"
                @click="startRename(group)"
              />
              <UButton
                color="error"
                variant="ghost"
                size="xs"
                icon="i-heroicons-trash"
                :aria-label="$t('contacts.groups_modal.delete_aria', { name: group.name })"
                @click="askToDelete(group)"
              />
            </template>
          </li>
        </ul>
      </div>

      <!--
        Confirmed inline rather than in a second dialog stacked on this one.
        Nested modals trap focus badly and, on a phone, the confirmation covers
        the thing it is asking about.
      -->
      <UAlert
        v-if="confirming"
        ref="confirmAlert"
        class="mt-4"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="$t('contacts.groups_modal.delete_title', { name: confirming.name })"
        :description="$t('contacts.groups_modal.delete_body')"
      >
        <template #actions>
          <UButton
            color="error"
            size="xs"
            :loading="removing"
            :label="$t('contacts.delete_confirm')"
            @click="doDelete"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            :label="$t('contacts.cancel')"
            @click="confirming = null"
          />
        </template>
      </UAlert>
    </template>

    <template #footer>
      <div class="flex justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          :label="$t('contacts.import.close')"
          @click="isOpen = false"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Create, rename and delete the groups a bulk send is addressed to.
 *
 * This existed as an API and a filter dropdown with nothing to fill it: a user
 * could filter by group forever without ever being able to make one, and the
 * bulk send screen — which requires a group — was unreachable as a result.
 *
 * Deleting a group never deletes its members. That is enforced server-side, but
 * it is also said out loud in the confirmation, because "delete group" is
 * otherwise indistinguishable from "delete these 40 people".
 */
import { ref, computed, watch, nextTick } from 'vue'
import { useContactGroups } from '~/composables/query/useContacts'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  workspaceId: { type: [Number, String], default: null },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const alert = useAlert()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

const workspaceId = computed(() => props.workspaceId)
const { groups, create, update, remove } = useContactGroups(workspaceId)

const newName = ref('')
const createError = ref('')
const editingId = ref(null)
const editingName = ref('')
const confirming = ref(null)

watch(isOpen, (open) => {
  if (!open) return

  newName.value = ''
  createError.value = ''
  editingId.value = null
  confirming.value = null
})

const createMutation = create()
const updateMutation = update()
const removeMutation = remove()

const creating = computed(() => createMutation.isPending.value)
const renaming = computed(() => updateMutation.isPending.value)
const removing = computed(() => removeMutation.isPending.value)

const readError = (error) => {
  const data = error?.response?._data ?? error?.data ?? {}

  // The duplicate-name rule is the only rejection users hit here, and it
  // arrives as a field bag rather than a message.
  return data.errors?.name?.[0] || data.message || t('contacts.groups_modal.failed')
}

const createGroup = () => {
  const name = newName.value.trim()

  if (!name) return

  createError.value = ''

  createMutation.mutate(
    { name },
    {
      onSuccess: () => {
        newName.value = ''
      },
      onError: (error) => {
        createError.value = readError(error)
      },
    },
  )
}

const startRename = (group) => {
  editingId.value = group.id
  editingName.value = group.name
  confirming.value = null
}

/**
 * The confirmation is appended below the list, which in a workspace with
 * twenty groups is below the fold of a scrolling dialog. Pressing the bin and
 * seeing nothing happen reads as a broken button, and the second press is on
 * a different row.
 */
const confirmAlert = ref(null)

const askToDelete = (group) => {
  confirming.value = group

  nextTick(() => {
    confirmAlert.value?.$el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  })
}

const saveRename = (group) => {
  const name = editingName.value.trim()

  if (!name || name === group.name) {
    editingId.value = null

    return
  }

  updateMutation.mutate(
    { id: group.id, data: { name } },
    {
      onSuccess: () => {
        editingId.value = null
      },
      onError: (error) => alert.error(readError(error)),
    },
  )
}

const doDelete = () => {
  if (!confirming.value) return

  removeMutation.mutate(
    { id: confirming.value.id },
    {
      onSuccess: () => {
        confirming.value = null
        alert.success(t('contacts.groups_modal.deleted'))
      },
      onError: (error) => alert.error(readError(error)),
    },
  )
}
</script>
