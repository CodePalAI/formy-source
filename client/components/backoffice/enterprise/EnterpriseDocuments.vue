<template>
  <UCard data-testid="enterprise-documents">
    <template #header>
      <h3 class="text-sm font-semibold">
        {{ t('admin.backoffice.enterprise.documents.title') }}
      </h3>
    </template>

    <p
      v-if="!documents.length"
      class="text-sm text-neutral-500"
    >
      {{ t('admin.backoffice.enterprise.documents.empty') }}
    </p>
    <ul
      v-else
      class="divide-y divide-neutral-100 dark:divide-neutral-800"
    >
      <li
        v-for="item in documents"
        :key="item.id"
        class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
      >
        <span class="flex min-w-0 items-center gap-2">
          <UBadge
            color="neutral"
            variant="subtle"
            size="sm"
          >
            {{ t(`admin.backoffice.enterprise.documents.kind.${item.kind}`) }}
          </UBadge>
          <bdi class="truncate">{{ item.title }}</bdi>
          <span
            v-if="item.contract_id !== contract.id"
            class="text-xs text-neutral-500"
          >{{ t('admin.backoffice.enterprise.documents.other_contract') }}</span>
        </span>
        <span class="flex items-center gap-2">
          <span class="text-xs text-neutral-500">{{ date(item.created_at, locale) }}</span>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-arrow-down-tray"
            :loading="downloading === item.id"
            :aria-label="t('admin.backoffice.enterprise.documents.download_named', { name: item.title })"
            @click="download(item)"
          />
        </span>
      </li>
    </ul>

    <form
      class="mt-4 grid gap-3 border-t border-neutral-100 pt-4 sm:grid-cols-4 dark:border-neutral-800"
      data-testid="enterprise-document-upload"
      @submit.prevent="upload"
    >
      <UFormField :label="t('admin.backoffice.enterprise.documents.kind_label')">
        <USelect
          v-model="form.kind"
          :items="kindItems"
          class="w-full"
        />
      </UFormField>
      <UFormField
        :label="t('admin.backoffice.enterprise.documents.title_label')"
        class="sm:col-span-2"
      >
        <UInput
          v-model="form.title"
          :dir="fieldDir(form.title)"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t('admin.backoffice.enterprise.documents.file')">
        <input
          ref="fileInput"
          type="file"
          :aria-label="t('admin.backoffice.enterprise.documents.file')"
          class="block w-full text-sm text-neutral-700 file:me-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-1.5 file:text-sm dark:text-neutral-300 dark:file:bg-neutral-800"
          accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.txt,.eml,.msg"
          @change="onFile"
        >
      </UFormField>
      <div class="flex justify-end sm:col-span-4">
        <UButton
          type="submit"
          size="sm"
          icon="i-heroicons-arrow-up-tray"
          :loading="uploadDocument.isPending.value"
          :disabled="!form.file || !form.title.trim()"
        >
          {{ t('admin.backoffice.enterprise.documents.upload') }}
        </UButton>
      </div>
    </form>
  </UCard>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import { DOCUMENT_KINDS, date, documentFilename, saveBlob } from '~/lib/backoffice/enterprise.js'

/** The quote, PO, invoices and approvals filed against the customer's contracts. */
const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const { uploadDocument } = useBackofficeEnterpriseMutations()
const { errorMessage } = useEnterpriseStepUp(false)

const documents = computed(() => props.customer.documents || [])
const kindItems = computed(() => DOCUMENT_KINDS.map((kind) => ({ value: kind, label: t(`admin.backoffice.enterprise.documents.kind.${kind}`) })))
const form = reactive({ kind: 'po', title: '', file: null })
const fileInput = ref(null)
const downloading = ref(null)

function onFile(event) {
  form.file = event.target.files?.[0] || null
  if (form.file && !form.title) form.title = form.file.name.replace(/\.[^.]+$/, '')
}

function upload() {
  if (!form.file || !form.title.trim()) return
  const data = new FormData()
  data.append('kind', form.kind)
  data.append('title', form.title.trim())
  data.append('file', form.file)
  uploadDocument.mutateAsync({ contractId: props.contract.id, formData: data })
    .then(() => {
      alert.success(t('admin.backoffice.enterprise.documents.uploaded'))
      form.title = ''
      form.file = null
      if (fileInput.value) fileInput.value.value = ''
    })
    .catch((error) => alert.error(errorMessage(error)))
}

function download(item) {
  downloading.value = item.id
  backofficeApi.enterprise.downloadDocument(item.id)
    .then((blob) => saveBlob(blob, documentFilename(item)))
    .catch((error) => alert.error(errorMessage(error)))
    .finally(() => {
      downloading.value = null
    })
}
</script>
