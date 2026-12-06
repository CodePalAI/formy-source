<template>
  <div>
    <SettingsTabHeader
      :description="$t('editor.form_settings.privacy.description')"
    />

    <SettingsUpgradeCard
      v-if="!canUseProtected"
      class="mb-6"
      :title="$t('editor.form_settings.privacy.upgrade_title')"
      :description="$t('editor.form_settings.privacy.upgrade_description')"
      :benefits="upgradeBenefits"
      @upgrade="requestProtectedUpgrade"
    />

    <SettingsSection
      :title="$t('editor.form_settings.privacy.preset_title')"
      :description="$t('editor.form_settings.privacy.preset_description')"
      icon="i-heroicons-lock-closed"
    >
      <template #status>
        <SettingsStatusBadge
          :label="activeStatus.label"
          :icon="activeStatus.icon"
          :tone="activeStatus.tone"
        />
      </template>

      <div class="grid gap-3 sm:grid-cols-2">
        <button
          v-for="preset in selectablePresets"
          :key="preset.key"
          type="button"
          :data-testid="`privacy-preset-${preset.key}`"
          :aria-pressed="currentPreset === preset.key"
          class="flex h-full flex-col rounded-lg border p-4 text-start transition-colors"
          :class="currentPreset === preset.key
            ? 'border-primary-500 bg-primary-50/60 ring-1 ring-primary-500'
            : 'border-ink-200 hover:border-ink-300 hover:bg-ink-50'"
          @click="choosePreset(preset.key)"
        >
          <span class="flex items-center gap-2">
            <UIcon
              :name="preset.icon"
              class="size-5 shrink-0"
              :class="currentPreset === preset.key ? 'text-primary-600' : 'text-ink-400'"
            />
            <span class="font-medium text-ink-900">{{ preset.title }}</span>
          </span>
          <span class="mt-2 text-sm text-ink-600">{{ preset.description }}</span>
        </button>

        <div
          v-for="preset in comingSoonPresets"
          :key="preset.key"
          :data-testid="`privacy-preset-${preset.key}`"
          class="flex h-full cursor-not-allowed flex-col rounded-lg border border-dashed border-ink-200 bg-ink-50/60 p-4 opacity-70"
        >
          <span class="flex items-center gap-2">
            <UIcon
              :name="preset.icon"
              class="size-5 shrink-0 text-ink-400"
            />
            <span class="font-medium text-ink-500">{{ preset.title }}</span>
            <SettingsStatusBadge
              :label="$t('editor.form_settings.privacy.coming_soon')"
              tone="neutral"
            />
          </span>
          <span class="mt-2 text-sm text-ink-500">{{ preset.description }}</span>
        </div>
      </div>

      <SettingsReveal :show="isProtected">
        <div class="space-y-4">
          <!--
            Never collapsed. The limits are the part an owner is most tempted to
            skip and the part they are most likely to be asked about later, so
            they sit open next to the promise rather than behind a disclosure.
          -->
          <div class="rounded-lg border border-ink-200 bg-ink-50/60 p-4">
            <p class="text-sm font-medium text-ink-900">
              {{ $t('editor.form_settings.privacy.limits_title') }}
            </p>
            <ul class="mt-2 space-y-1.5">
              <li
                v-for="limit in limitLines"
                :key="limit"
                class="flex items-start gap-2 text-sm text-ink-600"
              >
                <UIcon
                  name="i-heroicons-information-circle"
                  class="mt-0.5 size-4 shrink-0 text-ink-400"
                />
                <span>{{ limit }}</span>
              </li>
            </ul>
          </div>

          <UAlert
            v-if="forwardingIntegrationNames.length"
            color="warning"
            variant="subtle"
            icon="i-heroicons-arrow-top-right-on-square"
            data-testid="privacy-forwarding-warning"
            :title="$t('editor.form_settings.privacy.forwarding_title')"
            :description="$t('editor.form_settings.privacy.forwarding_description', {
              integrations: forwardingIntegrationList,
            })"
          />

          <div>
            <p class="text-sm font-medium text-ink-900">
              {{ $t('editor.form_settings.privacy.retention_title') }}
            </p>
            <p class="mt-1 text-sm text-ink-600">
              {{ $t('editor.form_settings.privacy.retention_description') }}
            </p>

            <UAlert
              v-if="retentionIncomplete"
              class="mt-3"
              color="warning"
              variant="subtle"
              icon="i-heroicons-exclamation-triangle"
              data-testid="privacy-retention-warning"
              :description="$t('editor.form_settings.privacy.retention_required', { tab: $t('editor.settings_modal.submission') })"
            />

            <div
              v-if="!hasRetentionWindow"
              class="mt-3 max-w-lg space-y-4"
            >
              <TextInput
                name="privacy_retention_justification"
                :form="form"
                :label="$t('editor.form_settings.privacy.retention_justification')"
                :help="$t('editor.form_settings.privacy.retention_justification_help')"
                wrapper-class="mb-0"
              />
              <TextInput
                name="privacy_retention_owner"
                :form="form"
                :label="$t('editor.form_settings.privacy.retention_owner')"
                :help="$t('editor.form_settings.privacy.retention_owner_help')"
                wrapper-class="mb-0"
              />
            </div>
            <p
              v-else
              class="mt-3 flex items-start gap-2 text-sm text-ink-600"
            >
              <UIcon
                name="i-heroicons-check-circle"
                class="mt-0.5 size-4 shrink-0 text-emerald-500"
              />
              <span>{{ $t('editor.form_settings.privacy.retention_window_set', { tab: $t('editor.settings_modal.submission') }) }}</span>
            </p>
          </div>
        </div>
      </SettingsReveal>
    </SettingsSection>

    <UModal
      v-model:open="confirmOpen"
      :title="$t('editor.form_settings.privacy.confirm_title')"
      :description="$t('editor.form_settings.privacy.confirm_description')"
      :ui="{ content: 'sm:max-w-lg' }"
      data-testid="privacy-confirm-dialog"
    >
      <template #body>
        <div class="space-y-4">
          <div>
            <p class="text-sm font-medium text-ink-900">
              {{ $t('editor.form_settings.privacy.confirm_changes_title') }}
            </p>
            <ul class="mt-2 space-y-1.5">
              <li
                v-for="change in pendingChanges"
                :key="change"
                class="flex items-start gap-2 text-sm text-ink-700"
              >
                <UIcon
                  name="i-heroicons-minus-circle"
                  class="mt-0.5 size-4 shrink-0 text-amber-500"
                />
                <span>{{ change }}</span>
              </li>
            </ul>
          </div>

          <UAlert
            v-if="forwardingIntegrationNames.length"
            color="warning"
            variant="subtle"
            icon="i-heroicons-arrow-top-right-on-square"
            :title="$t('editor.form_settings.privacy.forwarding_title')"
            :description="$t('editor.form_settings.privacy.forwarding_description', {
              integrations: forwardingIntegrationList,
            })"
          />

          <p class="text-sm text-ink-600">
            {{ $t('editor.form_settings.privacy.confirm_reversible') }}
          </p>
        </div>
      </template>

      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            data-testid="privacy-confirm-cancel"
            :label="$t('common.cancel')"
            @click="confirmOpen = false"
          />
          <UButton
            color="primary"
            data-testid="privacy-confirm-activate"
            :label="$t('editor.form_settings.privacy.confirm_activate')"
            @click="applyProtected"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import SettingsStatusBadge from './settings/SettingsStatusBadge.vue'
import SettingsReveal from './settings/SettingsReveal.vue'
import SettingsUpgradeCard from './settings/SettingsUpgradeCard.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import {
  NOTIFICATION_INTEGRATIONS,
  PRESET_PROTECTED,
  PRESET_STANDARD,
} from '~/lib/forms/privacy-presets'

const { t } = useI18n()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: currentWorkspace } = useCurrentWorkspace()

const planWorkspace = computed(
  () => formPlanWorkspace(form.value, currentWorkspace.value),
)

const {
  isAllowed: canUseProtected,
  requestUpgrade: requestProtectedUpgrade,
} = usePlanFeatureGate('protected_questionnaire', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.privacy.upgrade_title'),
  modalDescription: () => t('editor.form_settings.privacy.upgrade_description'),
})

const currentPreset = computed(
  () => form.value?.privacy_preset || PRESET_STANDARD,
)
const isProtected = computed(() => currentPreset.value === PRESET_PROTECTED)

const { list: listFormIntegrations, integrations: integrationCatalog } = useFormIntegrations()
const formIdForIntegrations = computed(() => form.value?.id ?? null)
const { data: formIntegrations } = listFormIntegrations(formIdForIntegrations)

const forwardingIntegrationNames = computed(() => {
  const rows = Array.isArray(formIntegrations.value) ? formIntegrations.value : []

  return [...new Set(
    rows
      .filter(row => row?.status === 'active'
        && row?.integration_id
        && !NOTIFICATION_INTEGRATIONS.includes(row.integration_id))
      .map(row => integrationCatalog.value?.get?.(row.integration_id)?.name || row.integration_id),
  )]
})

/**
 * Latin integration names comma-joined inside a Hebrew sentence sit between
 * bidi-neutral separators and render reversed. Isolating each entry keeps the
 * list readable under an RTL base direction.
 */
const forwardingIntegrationList = computed(
  () => forwardingIntegrationNames.value.map(name => `\u2068${name}\u2069`).join(', '),
)

const hasRetentionWindow = computed(
  () => Number(form.value?.submission_retention_value) > 0
    && !!form.value?.submission_retention_unit,
)

const retentionIncomplete = computed(() => {
  if (!isProtected.value || hasRetentionWindow.value) return false

  return !form.value?.privacy_retention_justification?.trim()
    || !form.value?.privacy_retention_owner?.trim()
})

const activeStatus = computed(() => {
  if (isProtected.value) {
    return {
      label: t('editor.form_settings.privacy.status_protected'),
      icon: 'i-heroicons-lock-closed',
      tone: retentionIncomplete.value ? 'warning' : 'active',
    }
  }

  return {
    label: t('editor.form_settings.privacy.status_standard'),
    icon: 'i-heroicons-lock-open',
    tone: 'neutral',
  }
})

const selectablePresets = computed(() => [
  {
    key: PRESET_STANDARD,
    icon: 'i-heroicons-adjustments-horizontal',
    title: t('editor.form_settings.privacy.preset_standard_title'),
    description: t('editor.form_settings.privacy.preset_standard_description'),
  },
  {
    key: PRESET_PROTECTED,
    icon: 'i-heroicons-lock-closed',
    title: t('editor.form_settings.privacy.preset_protected_title'),
    description: t('editor.form_settings.privacy.preset_protected_description'),
  },
])

/*
 * Shown greyed rather than hidden, deliberately. Omitting them would let the
 * protected preset read as the strongest protection that can exist, which is
 * the overclaim this whole feature was built to stop.
 */
const comingSoonPresets = computed(() => [
  {
    key: 'sealed',
    icon: 'i-heroicons-envelope',
    title: t('editor.form_settings.privacy.preset_sealed_title'),
    description: t('editor.form_settings.privacy.preset_sealed_description'),
  },
  {
    key: 'end_to_end',
    icon: 'i-heroicons-key',
    title: t('editor.form_settings.privacy.preset_e2e_title'),
    description: t('editor.form_settings.privacy.preset_e2e_description'),
  },
])

const limitLines = computed(() => [
  t('editor.form_settings.privacy.limit_staff_access'),
  t('editor.form_settings.privacy.limit_not_e2e'),
  t('editor.form_settings.privacy.limit_signature_evidence'),
  t('editor.form_settings.privacy.limit_existing_submissions'),
])

const upgradeBenefits = computed(() => [
  t('editor.form_settings.privacy.upgrade_benefit_ip'),
  t('editor.form_settings.privacy.upgrade_benefit_notifications'),
  t('editor.form_settings.privacy.upgrade_benefit_reversible'),
])

const pendingChanges = computed(() => {
  const changes = [
    t('editor.form_settings.privacy.change_ip'),
    t('editor.form_settings.privacy.change_partial'),
    t('editor.form_settings.privacy.change_notifications'),
    t('editor.form_settings.privacy.change_suggestions'),
  ]

  if (form.value?.analytics) {
    changes.push(t('editor.form_settings.privacy.change_analytics'))
  }

  return changes
})

const confirmOpen = ref(false)

const applyProtected = () => {
  form.value.privacy_preset = PRESET_PROTECTED
  confirmOpen.value = false
}

const choosePreset = (preset) => {
  if (preset === currentPreset.value) return

  if (preset === PRESET_STANDARD) {
    form.value.privacy_preset = PRESET_STANDARD
    return
  }

  if (!canUseProtected.value) {
    requestProtectedUpgrade()
    return
  }

  confirmOpen.value = true
}
</script>
