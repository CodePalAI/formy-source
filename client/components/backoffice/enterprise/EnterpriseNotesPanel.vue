<template>
  <div
    class="grid gap-4 xl:grid-cols-2"
    data-testid="enterprise-notes-panel"
  >
    <UCard class="xl:col-span-2">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.customer.details_title') }}
          </h3>
          <UBadge
            v-if="detailsPending"
            color="warning"
            variant="subtle"
          >
            {{ t('admin.backoffice.enterprise.entitlements.pending', { count: detailsPending }, detailsPending) }}
          </UBadge>
        </div>
      </template>
      <form
        class="grid gap-4 md:grid-cols-3"
        data-testid="enterprise-customer-details"
        @submit.prevent="saveDetails"
      >
        <UFormField
          :label="t('admin.backoffice.enterprise.customer.name')"
          required
        >
          <UInput
            v-model="details.name"
            :dir="fieldDir(details.name)"
            class="w-full"
            data-testid="enterprise-detail-name"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.customer.legal_name')">
          <UInput
            v-model="details.legal_name"
            :dir="fieldDir(details.legal_name)"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.customer.status')">
          <USelect
            v-model="details.status"
            :items="statusItems"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.customer.tax_id')">
          <UInput
            v-model="details.tax_id"
            dir="ltr"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.customer.billing_email')">
          <UInput
            v-model="details.billing_email"
            type="email"
            dir="ltr"
            class="w-full"
            data-testid="enterprise-detail-billing-email"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.customer.billing_address')">
          <UInput
            v-model="details.billing_address"
            :dir="fieldDir(details.billing_address)"
            class="w-full"
          />
        </UFormField>
        <div class="flex justify-end gap-2 md:col-span-3">
          <UButton
            color="neutral"
            variant="ghost"
            :disabled="!detailsPending"
            @click="resetDetails"
          >
            {{ t('admin.backoffice.enterprise.actions.reset') }}
          </UButton>
          <UButton
            type="submit"
            :loading="updateCustomer.isPending.value"
            :disabled="!detailsPending || !details.name.trim()"
          >
            {{ t('admin.backoffice.enterprise.actions.save') }}
          </UButton>
        </div>
      </form>
    </UCard>

    <UCard>
      <template #header>
        <h3 class="text-sm font-semibold">
          {{ t('admin.backoffice.enterprise.notes.title') }}
        </h3>
      </template>
      <form
        class="space-y-2"
        @submit.prevent="addNoteSubmit"
      >
        <UTextarea
          v-model="newNote"
          :dir="fieldDir(newNote)"
          :rows="3"
          :placeholder="t('admin.backoffice.enterprise.notes.placeholder')"
          :aria-label="t('admin.backoffice.enterprise.notes.add')"
          class="w-full"
          data-testid="enterprise-note-input"
        />
        <div class="flex justify-end">
          <UButton
            type="submit"
            size="sm"
            :loading="addNote.isPending.value"
            :disabled="!newNote.trim()"
          >
            {{ t('admin.backoffice.enterprise.notes.add') }}
          </UButton>
        </div>
      </form>
      <div
        v-if="notesLoading"
        class="mt-3 space-y-2"
      >
        <USkeleton
          v-for="index in 2"
          :key="index"
          class="h-10 w-full"
        />
      </div>
      <UAlert
        v-else-if="notesError && !notesData"
        class="mt-3"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      />
      <p
        v-else-if="!notes.length"
        class="mt-3 text-sm text-neutral-500"
      >
        {{ t('admin.backoffice.enterprise.notes.empty') }}
      </p>
      <ul
        v-else
        class="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800"
      >
        <li
          v-for="note in notes"
          :key="note.id"
          class="py-2.5"
        >
          <div class="flex items-start justify-between gap-2">
            <p class="min-w-0 flex-1 whitespace-pre-line text-sm text-neutral-800 [overflow-wrap:anywhere] dark:text-neutral-200">
              <UIcon
                v-if="note.pinned"
                name="i-heroicons-star-solid"
                class="me-1 size-4 align-text-bottom text-amber-500"
              />{{ note.body }}
            </p>
            <div class="flex shrink-0 gap-1">
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :icon="note.pinned ? 'i-heroicons-star-solid' : 'i-heroicons-star'"
                :aria-label="note.pinned ? t('admin.backoffice.enterprise.notes.unpin') : t('admin.backoffice.enterprise.notes.pin')"
                @click="togglePin(note)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-heroicons-trash"
                :aria-label="t('admin.backoffice.enterprise.actions.delete')"
                @click="deleteNote(note)"
              />
            </div>
          </div>
          <p class="mt-0.5 text-xs text-neutral-500">
            {{ note.author ? note.author.name : t('admin.backoffice.enterprise.notes.system') }} · {{ dateTime(note.created_at, locale) }}
          </p>
        </li>
      </ul>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.contacts.title') }}
          </h3>
          <UButton
            size="sm"
            icon="i-heroicons-plus"
            data-testid="enterprise-contact-new"
            @click="openContact(null)"
          >
            {{ t('admin.backoffice.enterprise.contacts.add') }}
          </UButton>
        </div>
      </template>
      <p
        v-if="!contacts.length"
        class="text-sm text-neutral-500"
      >
        {{ t('admin.backoffice.enterprise.contacts.empty') }}
      </p>
      <ul
        v-else
        class="divide-y divide-neutral-100 dark:divide-neutral-800"
      >
        <li
          v-for="contact in contacts"
          :key="contact.id"
          class="flex items-start justify-between gap-2 py-2.5"
        >
          <div class="min-w-0 [overflow-wrap:anywhere]">
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
              {{ contact.name }}
              <UBadge
                v-if="contact.is_primary"
                size="sm"
                variant="subtle"
              >
                {{ t('admin.backoffice.enterprise.contacts.primary') }}
              </UBadge>
            </p>
            <p class="text-xs text-neutral-500">
              <span v-if="contact.role_title">{{ contact.role_title }} · </span>
              <bdi
                v-if="contact.email"
                dir="ltr"
              >{{ contact.email }}</bdi>
              <span v-if="contact.phone"> · <bdi dir="ltr">{{ contact.phone }}</bdi></span>
            </p>
            <p class="mt-0.5 flex flex-wrap gap-x-2 text-xs text-neutral-500">
              <span v-if="contact.receives_alerts">{{ t('admin.backoffice.enterprise.contacts.receives_alerts') }}</span>
              <span v-if="contact.receives_reports">{{ t('admin.backoffice.enterprise.contacts.receives_reports') }}</span>
              <span v-if="contact.receives_invoices">{{ t('admin.backoffice.enterprise.contacts.receives_invoices') }}</span>
            </p>
          </div>
          <div class="flex shrink-0 gap-1">
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-pencil-square"
              :aria-label="t('admin.backoffice.enterprise.actions.edit_named', { name: contact.name })"
              @click="openContact(contact)"
            />
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-heroicons-trash"
              :aria-label="t('admin.backoffice.enterprise.actions.delete_named', { name: contact.name })"
              @click="deleteContact(contact)"
            />
          </div>
        </li>
      </ul>
    </UCard>

    <UModal
      v-model:open="contactOpen"
      :title="editingContact ? t('admin.backoffice.enterprise.contacts.edit_title') : t('admin.backoffice.enterprise.contacts.add')"
    >
      <template #body>
        <form
          id="enterprise-contact-form"
          class="grid gap-4 sm:grid-cols-2"
          data-testid="enterprise-contact-form"
          @submit.prevent="saveContact"
        >
          <UFormField
            :label="t('admin.backoffice.enterprise.contacts.name')"
            required
          >
            <UInput
              v-model="contact.name"
              :dir="fieldDir(contact.name)"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.contacts.role_title')">
            <UInput
              v-model="contact.role_title"
              :dir="fieldDir(contact.role_title)"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.contacts.email')">
            <UInput
              v-model="contact.email"
              type="email"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.contacts.phone')">
            <UInput
              v-model="contact.phone"
              type="tel"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <div class="space-y-2 sm:col-span-2">
            <USwitch
              v-model="contact.is_primary"
              :label="t('admin.backoffice.enterprise.contacts.primary')"
            />
            <USwitch
              v-model="contact.receives_alerts"
              :label="t('admin.backoffice.enterprise.contacts.receives_alerts')"
            />
            <USwitch
              v-model="contact.receives_reports"
              :label="t('admin.backoffice.enterprise.contacts.receives_reports')"
            />
            <USwitch
              v-model="contact.receives_invoices"
              :label="t('admin.backoffice.enterprise.contacts.receives_invoices')"
            />
          </div>
          <UFormField
            :label="t('admin.backoffice.enterprise.contacts.notes')"
            class="sm:col-span-2"
          >
            <UTextarea
              v-model="contact.notes"
              :dir="fieldDir(contact.notes)"
              :rows="2"
              class="w-full"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="contactOpen = false"
          >
            {{ t('admin.backoffice.enterprise.actions.cancel') }}
          </UButton>
          <UButton
            type="submit"
            form="enterprise-contact-form"
            :loading="savingContact"
            :disabled="!contact.name || !contact.name.trim()"
            data-testid="enterprise-contact-save"
          >
            {{ t('admin.backoffice.enterprise.actions.save') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useBackofficeEnterpriseMutations, useBackofficeEnterpriseNotes } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import { CUSTOMER_STATUSES, dateTime } from '~/lib/backoffice/enterprise.js'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const slug = computed(() => props.customer.slug)
const { data: notesData, isLoading: notesLoading, isError: notesError } = useBackofficeEnterpriseNotes(slug)
const {
  updateCustomer, addNote, updateNote, removeNote, addContact, updateContact, removeContact,
} = useBackofficeEnterpriseMutations()

const { errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))
const fail = (error) => alert.error(errorMessage(error))

const DETAIL_KEYS = ['name', 'legal_name', 'status', 'tax_id', 'billing_email', 'billing_address']
const details = reactive({})
function resetDetails() {
  for (const key of DETAIL_KEYS) details[key] = props.customer[key] ?? ''
}
// The customer refetches after every write on this page (a note, a contact).
// Take only the values the server changed, so unsaved edits survive.
watch(
  () => DETAIL_KEYS.map((key) => props.customer[key] ?? ''),
  (now, before) => {
    DETAIL_KEYS.forEach((key, index) => {
      if (!before || now[index] !== before[index]) details[key] = now[index]
    })
  },
  { immediate: true },
)
watch(() => props.customer.slug, resetDetails)

const detailsChanges = computed(() => {
  const changes = {}
  for (const key of DETAIL_KEYS) {
    const before = props.customer[key] ?? ''
    const after = typeof details[key] === 'string' ? details[key].trim() : details[key]
    if (after !== before) changes[key] = after === '' && key !== 'name' ? null : after
  }
  return changes
})
const detailsPending = computed(() => Object.keys(detailsChanges.value).length)
const statusItems = computed(() => CUSTOMER_STATUSES.map((value) => ({ value, label: t(`admin.backoffice.enterprise.customer_status.${value}`) })))

function saveDetails() {
  if (!detailsPending.value) return
  updateCustomer.mutateAsync({ slug: slug.value, data: detailsChanges.value })
    .then(() => alert.success(t('admin.backoffice.enterprise.customer.saved')))
    .catch(fail)
}

const notes = computed(() => notesData.value || [])
const newNote = ref('')
function addNoteSubmit() {
  const body = newNote.value.trim()
  if (!body) return
  addNote.mutateAsync({ slug: slug.value, data: { body } })
    .then(() => {
      newNote.value = ''
    })
    .catch(fail)
}
function togglePin(note) {
  updateNote.mutateAsync({ slug: slug.value, noteId: note.id, data: { pinned: !note.pinned } }).catch(fail)
}
function deleteNote(note) {
  alert.confirm(t('admin.backoffice.enterprise.notes.delete_confirm'), () => {
    removeNote.mutateAsync({ slug: slug.value, noteId: note.id }).catch(fail)
  })
}

const contacts = computed(() => props.customer.contacts || [])
const contactOpen = ref(false)
const editingContact = ref(null)
const savingContact = ref(false)
const contact = reactive({})
const CONTACT_KEYS = ['name', 'role_title', 'email', 'phone', 'notes']
const CONTACT_FLAGS = ['is_primary', 'receives_alerts', 'receives_reports', 'receives_invoices']

function openContact(row) {
  editingContact.value = row
  for (const key of CONTACT_KEYS) contact[key] = row?.[key] ?? ''
  for (const key of CONTACT_FLAGS) contact[key] = Boolean(row?.[key])
  contactOpen.value = true
}

function saveContact() {
  if (!contact.name?.trim()) return
  const data = {}
  for (const key of CONTACT_KEYS) data[key] = contact[key]?.trim() ? contact[key].trim() : null
  for (const key of CONTACT_FLAGS) data[key] = contact[key]
  savingContact.value = true
  const request = editingContact.value
    ? updateContact.mutateAsync({ slug: slug.value, contactId: editingContact.value.id, data })
    : addContact.mutateAsync({ slug: slug.value, data })
  request
    .then(() => {
      contactOpen.value = false
    })
    .catch(fail)
    .finally(() => {
      savingContact.value = false
    })
}

function deleteContact(row) {
  alert.confirm(t('admin.backoffice.enterprise.contacts.delete_confirm', { name: row.name }), () => {
    removeContact.mutateAsync({ slug: slug.value, contactId: row.id }).catch(fail)
  })
}
</script>
