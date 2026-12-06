<template>
  <div
    class="space-y-4"
    data-testid="enterprise-alerts-panel"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <template v-else>
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">
                {{ t('admin.backoffice.enterprise.alerts.settings_title') }}
              </h3>
              <p class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.alerts.settings_description', { thresholds: thresholdsText }) }}
              </p>
            </div>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path"
              :loading="evaluateAlerts.isPending.value"
              data-testid="enterprise-alerts-evaluate"
              @click="evaluate"
            >
              {{ t('admin.backoffice.enterprise.alerts.evaluate') }}
            </UButton>
          </div>
        </template>

        <div class="grid gap-4 lg:grid-cols-2">
          <div>
            <p class="text-xs font-medium text-neutral-500">
              {{ t('admin.backoffice.enterprise.alerts.recipients') }}
            </p>
            <p
              v-if="!recipients.length"
              class="mt-1 text-sm text-amber-700 dark:text-amber-400"
            >
              {{ t('admin.backoffice.enterprise.alerts.no_recipients') }}
            </p>
            <ul
              v-else
              class="mt-1 flex flex-wrap gap-1"
            >
              <li
                v-for="email in recipients"
                :key="email"
                class="min-w-0 max-w-full"
              >
                <UBadge
                  color="neutral"
                  variant="subtle"
                  class="max-w-full"
                >
                  <bdi
                    dir="ltr"
                    class="min-w-0 [overflow-wrap:anywhere]"
                  >{{ email }}</bdi>
                </UBadge>
              </li>
            </ul>
            <p class="mt-2 text-xs text-neutral-500">
              {{ t('admin.backoffice.enterprise.alerts.recipients_help') }}
              <NuxtLink
                :to="sectionPath(customer.slug, 'workspaces')"
                class="text-primary-700 hover:underline dark:text-primary-300"
              >{{ t('admin.backoffice.enterprise.alerts.recipients_manage') }}</NuxtLink>
            </p>
          </div>
          <form
            class="flex flex-wrap items-end gap-2"
            @submit.prevent="sendTest"
          >
            <UFormField
              :label="t('admin.backoffice.enterprise.alerts.test_email')"
              :description="t('admin.backoffice.enterprise.alerts.test_help')"
              class="min-w-56 flex-1"
            >
              <UInput
                v-model="testEmail"
                type="email"
                dir="ltr"
                class="w-full"
                data-testid="enterprise-alerts-test-email"
              />
            </UFormField>
            <UButton
              type="submit"
              size="sm"
              icon="i-heroicons-paper-airplane"
              :loading="testAlert.isPending.value"
            >
              {{ t('admin.backoffice.enterprise.alerts.test') }}
            </UButton>
          </form>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.alerts.history') }}
            </h3>
            <EnterpriseCsvButton
              :columns="csvColumns"
              :rows="alerts"
              :filename="csvFilename(customer.slug, 'alerts')"
              test-id="enterprise-alerts-csv"
            />
          </div>
        </template>
        <div
          v-if="isLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="index in 3"
            :key="index"
            class="h-10 w-full"
          />
        </div>
        <UAlert
          v-else-if="isError && !data"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.enterprise.errors.load')"
        />
        <p
          v-else-if="!alerts.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.enterprise.alerts.empty') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-100 dark:divide-neutral-800"
        >
          <li
            v-for="item in alerts"
            :key="item.id"
            class="flex flex-wrap items-center justify-between gap-3 py-2.5"
            :data-testid="`enterprise-alert-${item.id}`"
          >
            <div class="min-w-0 flex-1">
              <p class="flex flex-wrap items-center gap-2 text-sm">
                <UBadge
                  :color="alertColor(item.level)"
                  variant="subtle"
                  size="sm"
                >
                  {{ t(`admin.backoffice.enterprise.alerts.metric.${item.metric}`) }}
                </UBadge>
                <span>{{ describe(item) }}</span>
              </p>
              <p class="mt-0.5 flex flex-wrap gap-x-3 text-xs text-neutral-500">
                <span>{{ dateTime(item.created_at, locale) }}</span>
                <span v-if="item.payload && item.payload.suppressed">{{ t('admin.backoffice.enterprise.alerts.suppressed') }}</span>
                <span v-else-if="item.notified_at">{{ t('admin.backoffice.enterprise.alerts.sent_to', { count: item.recipients_count }, item.recipients_count) }}</span>
                <span v-else>{{ t('admin.backoffice.enterprise.alerts.not_sent') }}</span>
                <NuxtLink
                  v-if="item.admin_alert_id"
                  to="/admin/alerts"
                  class="text-primary-700 hover:underline dark:text-primary-300"
                >{{ t('admin.backoffice.enterprise.alerts.in_queue') }}</NuxtLink>
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-heroicons-envelope"
              :loading="resending === item.id"
              :disabled="resending !== null"
              @click="resend(item)"
            >
              {{ t('admin.backoffice.enterprise.alerts.resend') }}
            </UButton>
          </li>
        </ul>
      </UCard>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useBackofficeEnterpriseAlerts, useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { alertColor, alertMessage, dateTime, percent, sectionPath } from '~/lib/backoffice/enterprise.js'
import { alertColumns, csvFilename } from '~/lib/backoffice/enterprise-csv.js'
import EnterpriseNoContract from './EnterpriseNoContract.vue'
import EnterpriseCsvButton from './EnterpriseCsvButton.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const { data, isLoading, isError } = useBackofficeEnterpriseAlerts(computed(() => props.contract?.id || null))
const { resendAlert, testAlert, evaluateAlerts } = useBackofficeEnterpriseMutations()

const alerts = computed(() => data.value?.data || [])
const recipients = computed(() => data.value?.recipients || [])
const csvColumns = computed(() => alertColumns(t, locale.value))
const thresholdsText = computed(() => (data.value?.thresholds || [80, 100]).map((value) => percent(value, locale.value)).join(' · '))

function describe(item) {
  const message = alertMessage(item, locale.value)
  return message.plural === undefined ? t(message.key, message.params) : t(message.key, message.params, message.plural)
}

const testEmail = ref('')
function sendTest() {
  testAlert.mutateAsync({ contractId: props.contract.id, data: testEmail.value ? { email: testEmail.value } : {} })
    .then((response) => alert.success(t('admin.backoffice.enterprise.alerts.test_sent', { email: response?.email || testEmail.value })))
    .catch(() => alert.error(t('admin.backoffice.enterprise.errors.generic')))
}

function evaluate() {
  evaluateAlerts.mutateAsync(props.contract.id)
    .then((response) => alert.success(t('admin.backoffice.enterprise.alerts.evaluated', { count: response?.raised ?? 0 }, response?.raised ?? 0)))
    .catch(() => alert.error(t('admin.backoffice.enterprise.errors.generic')))
}

const resending = ref(null)
function resend(item) {
  resending.value = item.id
  resendAlert.mutateAsync(item.id)
    .then((response) => {
      // `sent` says whether the alert went out; how many it reached is on the alert.
      const reached = response?.sent ? (response?.data?.recipients_count ?? 0) : 0
      alert.success(t('admin.backoffice.enterprise.alerts.resent', { count: reached }, reached))
    })
    .catch(() => alert.error(t('admin.backoffice.enterprise.errors.generic')))
    .finally(() => {
      resending.value = null
    })
}
</script>
