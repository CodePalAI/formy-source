<template>
  <!-- Close open portals on entitlement changes without reinitializing the integration draft. -->
  <div
    :key="unavailableWithoutUpgrade ? 'unavailable' : logicLocked ? 'locked' : 'available'"
    :class="wrapperClass"
    :style="inputStyle"
  >
    <div class="flex justify-between">
      <slot name="status">
        <toggle-switch-input
          v-model="statusToggle"
          name="status"
          :label="$t('integrations.status_toggle_label')"
          :help="statusHelp"
        />
      </slot>
    </div>

    <slot />

    <slot name="logic">
      <PlanFeatureGate
        :feature="requiredFeature"
        :allowed="!logicLocked"
        :workspace="planWorkspace"
        :label="$t('integrations.logic.heading')"
      >
      <div
        class="border-t mt-6 pt-6"
        :inert="unavailableWithoutUpgrade || undefined"
      >
        <collapse
          v-model="showLogic"
          class="w-full"
        >
          <template #title>
            <div class="flex gap-x-3 items-start pe-8">
              <div
                class="transition-colors"
                :class="{
                  'text-brand-600': showLogic,
                  'text-neutral-300': !showLogic,
                }"
              >
                <Icon
                  name="material-symbols:settings"
                  size="30px"
                />
              </div>
              <div class="flex-grow">
                <h3 class="font-semibold">
                  {{ $t('integrations.logic.heading') }}
                  <ProTag
                    v-if="requiredFeature && !unavailableWithoutUpgrade"
                    :feature="requiredFeature"
                    :allowed="canConfigure"
                    :workspace="planWorkspace"
                    :interactive="false"
                  />
                </h3>
                <p class="text-neutral-500 text-xs">
                  {{ logicSummary }}
                </p>
              </div>
            </div>
          </template>


          <p class="text-xs font-medium text-gray-600 mb-2 mt-4">{{ $t('integrations.logic.title') }}</p>
          <p class="text-neutral-500 text-xs mb-3">
            {{ $t('integrations.logic.description_prefix') }}<span class="font-semibold">{{ $t('integrations.logic.description_emphasis') }}</span>{{ $t('integrations.logic.description_suffix') }}
          </p>
          <div class="p-3 border border-gray-200 rounded-lg bg-gray-50/50 mt-4">
            <condition-editor
              ref="filter-editor"
              v-model="modelValue.logic"
              class="integration-logic"
              :form="form"
            />
          </div>
        </collapse>
      </div>
      </PlanFeatureGate>
    </slot>
  </div>
</template>

<script setup>
import ConditionEditor from "~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue"
import Collapse from "~/components/app/Collapse.vue"
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { integrationRequiredFeature } from '~/lib/plan/integration-gates'
import { integrationHasPlanFeature, integrationUnavailableWithoutUpgrade } from './useIntegrationCatalog'

const props = defineProps({
  integration: { type: Object, required: true },
  modelValue: { type: Object, required: false },
  wrapperClass: { type: String, required: false },
  inputStyle: { type: Object, required: false },
  form: { type: Object, required: false },
  statusHelp: { type: String, default: null },
})

defineEmits(["close"])
const { t } = useI18n()
const { current: workspace, workspaces } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value, workspaces?.value))
const requiredFeature = computed(() => integrationRequiredFeature(props.integration))
const { isAllowed: fallbackAllowed } = usePlanFeatureGate(requiredFeature, { workspace: planWorkspace })
const canConfigure = computed(() => integrationHasPlanFeature(
  requiredFeature.value, planWorkspace.value, fallbackAllowed.value,
))
const unavailableWithoutUpgrade = computed(() => integrationUnavailableWithoutUpgrade(props.integration, planWorkspace.value))
const logicLocked = computed(() => !unavailableWithoutUpgrade.value && !!requiredFeature.value && !canConfigure.value)
const showLogic = ref(!!props.modelValue.logic || logicLocked.value)
watch(logicLocked, (locked) => {
  if (locked) showLogic.value = true
})

const statusToggle = computed({
  get: () => props.modelValue.status === 'active',
  set: (value) => {
    props.modelValue.status = value ? 'active' : 'inactive'
  }
})

const conditionCount = computed(() => {
  const logic = props.modelValue.logic

  if (!logic) return 0

  return logic.children?.length || (logic.identifier ? 1 : 0)
})

/**
 * The heading names the job so it reads the same before and after; what
 * changed belongs here, where a count is more use than the word "configured".
 */
const logicSummary = computed(() => {
  const count = conditionCount.value

  if (count === 0) return t('integrations.logic.add_help')
  if (count === 1) return t('integrations.logic.configured_help_one')

  return t('integrations.logic.configured_help', { count })
})
</script>

<style lang="scss">
.integration-logic {
  .query-builder-group__group-children {
    margin: 4px 0px 0px 0px !important;
  }
}
</style>
