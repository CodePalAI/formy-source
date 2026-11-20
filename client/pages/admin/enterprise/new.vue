<template>
  <div
    class="max-w-2xl space-y-4"
    data-testid="enterprise-new"
  >
    <div>
      <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.enterprise.create.title') }}
      </h2>
      <p class="text-sm text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.enterprise.create.description') }}
      </p>
    </div>

    <form
      class="space-y-4"
      @submit.prevent="submit"
    >
      <UCard>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.name')"
            required
            class="sm:col-span-2"
          >
            <UInput
              v-model="form.name"
              :dir="fieldDir(form.name)"
              :disabled="customerCreated"
              class="w-full"
              data-testid="enterprise-new-name"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.slug')"
            :description="t('admin.backoffice.enterprise.create.slug_help')"
            :error="slugError"
            required
          >
            <UInput
              v-model="form.slug"
              :disabled="customerCreated"
              dir="ltr"
              class="w-full font-mono"
              data-testid="enterprise-new-slug"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.fields.tax_id')">
            <UInput
              v-model="form.tax_id"
              :disabled="customerCreated"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.legal_name')"
            class="sm:col-span-2"
          >
            <UInput
              v-model="form.legal_name"
              :dir="fieldDir(form.legal_name)"
              :disabled="customerCreated"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.billing_email')"
            class="sm:col-span-2"
          >
            <UInput
              v-model="form.billing_email"
              :disabled="customerCreated"
              type="email"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
        </div>
      </UCard>

      <UCard>
        <UCheckbox
          v-model="withContract"
          :label="t('admin.backoffice.enterprise.create.with_contract')"
          :description="t('admin.backoffice.enterprise.create.with_contract_help')"
        />
        <div
          v-if="withContract"
          class="mt-4 grid gap-4 sm:grid-cols-2"
        >
          <UFormField :label="t('admin.backoffice.enterprise.fields.quote_number')">
            <UInput
              v-model="form.quote_number"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.price')"
            :description="t('admin.backoffice.enterprise.create.price_help')"
          >
            <UInput
              v-model="form.price"
              inputmode="decimal"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
        </div>
      </UCard>

      <UAlert
        v-if="submitError"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="customerCreated ? t('admin.backoffice.enterprise.create.contract_failed') : submitError"
        :description="customerCreated ? submitError : undefined"
        data-testid="enterprise-new-error"
      >
        <template
          v-if="customerCreated"
          #actions
        >
          <UButton
            :to="customerUrl"
            size="xs"
            color="error"
            variant="soft"
            data-testid="enterprise-new-open-customer"
          >
            {{ t('admin.backoffice.enterprise.create.open_customer') }}
          </UButton>
        </template>
      </UAlert>

      <div class="flex justify-end gap-2">
        <UButton
          to="/admin/enterprise"
          color="neutral"
          variant="ghost"
        >
          {{ t('admin.backoffice.enterprise.actions.cancel') }}
        </UButton>
        <UButton
          type="submit"
          :loading="saving"
          :disabled="!canSubmit"
          data-testid="enterprise-new-submit"
        >
          {{ customerCreated ? t('admin.backoffice.enterprise.create.retry_contract') : t('admin.backoffice.enterprise.create.submit') }}
        </UButton>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import { shekelsToAgorot } from '~/lib/backoffice/enterprise.js'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const { t } = useI18n()
const router = useRouter()
const alert = useAlert()
useOpnSeoMeta({ title: t('admin.backoffice.enterprise.create.title') })

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const form = reactive({
  name: '',
  slug: '',
  legal_name: '',
  tax_id: '',
  billing_email: '',
  quote_number: '',
  price: '8400',
})
const withContract = ref(true)
const saving = ref(false)
const submitError = ref('')
/** Set once the customer exists, so a retry after a failed draft creates only the draft. */
const createdSlug = ref(null)
const customerCreated = computed(() => createdSlug.value !== null)
const customerUrl = computed(() => `/admin/enterprise/${encodeURIComponent(createdSlug.value ?? '')}`)

const { createCustomer, createContract } = useBackofficeEnterpriseMutations()
const { errorMessage } = useEnterpriseStepUp(false)

const slugError = computed(() => {
  if (!form.slug) return undefined
  if (form.slug === 'new' || !SLUG.test(form.slug)) return t('admin.backoffice.enterprise.create.slug_invalid')
  return undefined
})
const canSubmit = computed(() => form.name.trim() !== '' && form.slug !== '' && !slugError.value && !saving.value)

function submit() {
  if (!canSubmit.value) return
  saving.value = true
  submitError.value = ''

  const customer = {
    name: form.name.trim(),
    slug: form.slug,
    legal_name: form.legal_name || null,
    tax_id: form.tax_id || null,
    billing_email: form.billing_email || null,
  }

  const created = customerCreated.value
    ? Promise.resolve()
    : createCustomer.mutateAsync(customer).then(() => {
        createdSlug.value = customer.slug
      })

  created
    .then(() => {
      if (!withContract.value) return null
      const price = shekelsToAgorot(form.price)
      return createContract.mutateAsync({
        slug: customer.slug,
        data: {
          quote_number: form.quote_number || null,
          ...(price === null ? {} : { price_agorot: price }),
        },
      })
    })
    .then(() => {
      alert.success(t('admin.backoffice.enterprise.create.created'))
      return router.push(`/admin/enterprise/${encodeURIComponent(customer.slug)}${withContract.value ? '/contract' : ''}`)
    })
    .catch((error) => {
      submitError.value = errorMessage(error)
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
