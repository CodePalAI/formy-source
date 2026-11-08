<template>
  <UModal
    v-model:open="isOpen"
    :title="contact ? $t('contacts.edit_title') : $t('contacts.add_title')"
  >
    <template #body>
      <form
        class="space-y-4"
        @submit.prevent="save"
      >
        <UFormField
          :label="$t('contacts.email')"
          :error="errors.email"
          required
        >
          <UInput
            v-model="form.email"
            type="email"
            dir="ltr"
            autocomplete="email"
            placeholder="dana@company.co.il"
            data-testid="contact-email"
          />
        </UFormField>

        <UFormField
          :label="$t('contacts.name')"
          :error="errors.name"
        >
          <UInput
            v-model="form.name"
            :dir="fieldDir(form.name)"
            data-testid="contact-name"
          />
        </UFormField>

        <UFormField
          :label="$t('contacts.phone')"
          :help="$t('contacts.phone_help')"
          :error="errors.phone"
        >
          <UInput
            v-model="form.phone"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            dir="ltr"
            placeholder="052-234-5678"
            data-testid="contact-phone"
          />
        </UFormField>

        <UFormField
          :label="$t('contacts.company')"
          :error="errors.company"
        >
          <UInput
            v-model="form.company"
            :dir="fieldDir(form.company)"
          />
        </UFormField>

        <UFormField
          :label="$t('contacts.locale')"
          :help="$t('contacts.locale_help')"
          :error="errors.locale"
        >
          <USelect
            v-model="form.locale"
            :items="localeOptions"
            value-key="value"
          />
        </UFormField>

        <UFormField
          v-if="groups.length"
          :label="$t('contacts.groups')"
        >
          <div class="flex flex-wrap gap-2">
            <UCheckbox
              v-for="group in groups"
              :key="group.id"
              :model-value="form.group_ids.includes(group.id)"
              :label="group.name"
              @update:model-value="toggleGroup(group.id)"
            />
          </div>
        </UFormField>

        <UFormField
          :label="$t('contacts.notes')"
          :help="$t('contacts.notes_help')"
          :error="errors.notes"
        >
          <UTextarea
            v-model="form.notes"
            :dir="fieldDir(form.notes)"
            :rows="3"
            class="w-full"
            data-testid="contact-notes"
          />
        </UFormField>

        <p
          v-if="generalError"
          class="text-sm text-red-600"
          role="alert"
        >
          {{ generalError }}
        </p>
      </form>
    </template>

    <template #footer>
      <div class="flex justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          :label="$t('contacts.cancel')"
          @click="isOpen = false"
        />
        <UButton
          color="primary"
          :loading="saving"
          :label="$t('contacts.save')"
          data-testid="contact-save"
          @click="save"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Add or edit one contact.
 *
 * Server-side validation is surfaced field by field rather than as one banner:
 * a rejected phone number is instantly actionable next to the phone box, where
 * the same sentence at the top of the form is not.
 */
import { ref, computed, watch } from 'vue'
import { useContacts } from '~/composables/query/useContacts'
import { readableMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  contact: { type: Object, default: null },
  groups: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String], default: null },
})

const emit = defineEmits(['update:modelValue', 'saved'])

const { t } = useI18n()
const alert = useAlert()

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

const blank = () => ({
  email: '',
  name: '',
  phone: '',
  company: '',
  locale: null,
  notes: '',
  group_ids: [],
})

const form = ref(blank())
const errors = ref({})
const generalError = ref('')

// Drives which language the signing invitation goes out in, so it is worth
// setting per contact rather than per workspace.
const localeOptions = computed(() => [
  { value: null, label: t('contacts.locale_default') },
  { value: 'he', label: t('contacts.locale_he') },
  { value: 'en', label: t('contacts.locale_en') },
])

// Reset on open rather than on close: reopening should start clean, but
// clearing on close makes every field flicker empty during the dialog's exit
// animation.
watch(
  () => [props.modelValue, props.contact],
  ([open]) => {
    if (!open) return

    errors.value = {}
    generalError.value = ''

    form.value = props.contact
      ? {
          email: props.contact.email ?? '',
          name: props.contact.name ?? '',
          phone: props.contact.phone ?? '',
          company: props.contact.company ?? '',
          locale: props.contact.locale ?? null,
          notes: props.contact.notes ?? '',
          group_ids: (props.contact.groups ?? []).map((group) => group.id),
        }
      : blank()
  },
  { immediate: true },
)

const workspaceId = computed(() => props.workspaceId)
const { create, update } = useContacts(workspaceId)

const createMutation = create()
const updateMutation = update()

const saving = computed(
  () => createMutation.isPending.value || updateMutation.isPending.value,
)

const toggleGroup = (groupId) => {
  const index = form.value.group_ids.indexOf(groupId)

  if (index === -1) {
    form.value.group_ids.push(groupId)
  } else {
    form.value.group_ids.splice(index, 1)
  }
}

const onError = (error) => {
  const status = error?.response?.status ?? error?.statusCode
  const data = error?.response?._data ?? error?.data ?? {}

  if (status === 422) {
    // Laravel returns either a field bag or, for the phone check, a bare
    // message. Both have to reach the user: a 422 that renders as nothing is
    // a form that appears to do nothing when pressed.
    errors.value = Object.fromEntries(
      Object.entries(data.errors ?? {}).map(([key, messages]) => [
        key,
        Array.isArray(messages) ? messages[0] : messages,
      ]),
    )

    if (!Object.keys(errors.value).length) {
      generalError.value = readableMessage(data?.message) || t('contacts.save_failed')
    }

    return
  }

  generalError.value = readableMessage(data?.message) || t('contacts.save_failed')
}

const save = () => {
  errors.value = {}
  generalError.value = ''

  const payload = {
    ...form.value,
    // Empty strings would fail the server's nullable rules; the user means
    // "no phone", not "the empty phone".
    phone: form.value.phone || null,
    name: form.value.name || null,
    company: form.value.company || null,
    notes: form.value.notes || null,
  }

  const done = () => {
    alert.success(t('contacts.saved'))
    emit('saved')
  }

  if (props.contact) {
    updateMutation.mutate(
      { id: props.contact.id, data: payload },
      { onSuccess: done, onError },
    )

    return
  }

  createMutation.mutate(payload, { onSuccess: done, onError })
}
</script>
