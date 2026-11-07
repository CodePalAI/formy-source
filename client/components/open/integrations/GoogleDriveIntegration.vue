<template>
  <IntegrationWrapper
    v-model="props.integrationData"
    :integration="props.integration"
    :form="form"
  >
    <div class="mb-4">
      <p class="text-neutral-500 mb-4">
        {{ $t('integrations.google_drive.intro') }}
      </p>

      <!--
        Nothing this integration does is visible until a submission carries a
        file, so a form that cannot collect one produces silence: the setup
        completes, responses arrive, and the only account of what happened is a
        status line on the card afterwards. Said here instead, while the author
        is still in the screen where they can act on it.
      -->
      <UAlert
        v-if="!formCollectsFiles"
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="subtle"
        class="mb-4"
        :title="$t('integrations.google_drive.needs_file_field_title')"
        :description="$t('integrations.google_drive.needs_file_field_body')"
      />

      <!--
        A form that can collect a file but never insists on one produces the
        same silence for a different reason, and the usual first test — send
        something through quickly — is exactly the response that carries no
        file. Stated as a note rather than a warning: nothing is misconfigured.
      -->
      <UAlert
        v-else-if="filesAreOptional"
        icon="i-heroicons-information-circle"
        color="neutral"
        variant="subtle"
        class="mb-4"
        :title="$t('integrations.google_drive.optional_file_field_title')"
        :description="$t('integrations.google_drive.optional_file_field_body', { fields: optionalFieldNames }, fileFields.length)"
      />

      <GoogleAccountPicker
        :integration-data="integrationData"
        :label="$t('integrations.google_drive.account')"
        feature="file_upload"
        :workspace="planWorkspace"
      />

      <!-- Matches Sheets: the destination settings appear once there is an
           account to attach them to, rather than as a wall of fields that
           cannot be saved yet. -->
      <template v-if="integrationData.oauth_id">
        <TextInput
          name="data.root_folder_name"
          :form="integrationData"
          class="mt-4"
          :label="$t('integrations.google_drive.root_folder')"
          :placeholder="form.title"
        >
          <template #help>
            <InputHelp>{{ $t('integrations.google_drive.root_folder_help') }}</InputHelp>
          </template>
        </TextInput>

        <PlanFeatureGate
          feature="drive_folder_routing"
          :workspace="planWorkspace"
          :allowed="canRouteFolders"
          :label="$t('integrations.google_drive.folder_path')"
          :upgrade-modal-title="$t('integrations.google_drive.folder_path')"
          :upgrade-modal-description="$t('integrations.google_drive.folder_path_upgrade')"
          class="mt-4"
        >
        <MentionInput
          :key="canRouteFolders ? 'available' : 'locked'"
          :form="integrationData"
          :mentions="form.properties"
          upgrade-scenario="drive_folder_routing"
          :upgrade-title="$t('integrations.google_drive.folder_path')"
          :upgrade-description="$t('integrations.google_drive.folder_path_upgrade')"
          date-parts
          name="data.folder_path"
          :label="$t('integrations.google_drive.folder_path')"
          :mention-button-label="$t('integrations.google_drive.add_field')"
        >
          <template #label>
            <span>{{ $t('integrations.google_drive.folder_path') }}</span>
            <ProTag
              feature="drive_folder_routing"
              :allowed="canRouteFolders"
              :workspace="planWorkspace"
              :interactive="false"
              class="ms-1"
            />
          </template>
          <template #help>
            <!--
              What the field does is said either way. A locked row that shows
              only a price tag asks an author to buy something it has not
              described.
            -->
            <InputHelp>
              <span>{{ $t('integrations.google_drive.folder_path_help') }}</span>
            </InputHelp>
          </template>
        </MentionInput>
        </PlanFeatureGate>

        <!--
          The field shows which columns were picked and nothing about the shape
          they make. That is how "a folder per day" and "a folder per month"
          look identical while being written, and why an author with a perfectly
          good three-level path still has to ask whether it is a tree.
        -->
        <div
          v-if="folderPreview.length"
          class="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs text-ink-500"
        >
          <span class="text-ink-500">{{ $t('integrations.google_drive.folder_preview') }}</span>
          <span class="font-medium text-ink-700">{{ rootFolderPreview }}</span>
          <template
            v-for="(segment, index) in folderPreview"
            :key="index"
          >
            <UIcon
              name="i-heroicons-chevron-left-20-solid"
              class="size-3.5 shrink-0 text-ink-300 rtl:rotate-0 ltr:rotate-180"
              aria-hidden="true"
            />
            <span class="font-medium text-ink-700">{{ segment }}</span>
          </template>
        </div>
      </template>

    </div>
  </IntegrationWrapper>
</template>

<script setup>
import IntegrationWrapper from './components/IntegrationWrapper.vue'
import GoogleAccountPicker from './components/GoogleAccountPicker.vue'
import ProTag from '~/components/app/ProTag.vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { isolate } from '~/lib/bidi.js'
import { previewFolderPath } from '~/lib/forms/mention-preview'

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  integrationData: { type: Object, required: true },
  formIntegrationId: { type: Number, required: false, default: null }
})

/**
 * Delivering files into one folder follows the plan that can collect files at
 * all; sorting them by what the answers said is the part that replaces
 * somebody's afternoon, and the part gated higher. Described and badged rather
 * than hidden, so an author can see what the upgrade buys — and the mention
 * button stays live, because pressing it is how the upgrade is offered.
 *
 * The handler asks the same question on every run — a stored template is just a
 * string, and a workspace can be downgraded long after it was written.
 */
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const { isAllowed: canRouteFolders, guard: guardFolderRouting } = usePlanFeatureGate('drive_folder_routing', {
  workspace: planWorkspace,
})
const originalFolderPath = props.integrationData.data?.folder_path ?? ''
function guardSave() {
  return (props.integrationData.data?.folder_path ?? '') === originalFolderPath || guardFolderRouting()
}
defineExpose({ guardSave })

/**
 * Mirrors `SubmissionFilePathService::carriesUploads()` — a `url` field with
 * `file_upload` is a file field everywhere else in the product, so it has to
 * count here too, or the warning would fire on a form that works.
 */
const fileFields = computed(() =>
  (props.form?.properties ?? []).filter((property) => {
    const type = property?.type

    return type === 'files' || type === 'signature' || (type === 'url' && property?.file_upload)
  })
)

const formCollectsFiles = computed(() => fileFields.value.length > 0)

/**
 * Every file field optional means a response can legitimately arrive with
 * nothing to file. The run is skipped rather than failed, which is correct and
 * indistinguishable from a broken setup for anyone who tests by submitting a
 * quick empty response — so it is said before that test, not after it.
 */
const filesAreOptional = computed(
  () => formCollectsFiles.value && fileFields.value.every((property) => !property?.required),
)

/**
 * Named rather than described. "The file upload field" sent an author hunting
 * for a control that need not exist — a signature or a URL field with uploads
 * counts here too — and said "the" about forms that have several.
 *
 * Bidi-isolated because a field name is author-written: a Latin name inside a
 * Hebrew sentence otherwise drags the punctuation around it out of order.
 */
const optionalFieldNames = computed(
  () => fileFields.value.map((property) => isolate(property?.name ?? '')).join(', '),
)

/**
 * What the configured path will actually build, level by level.
 *
 * Sample values rather than a real submission: this is being written before the
 * form has answers, and it is the *shape* the author cannot see — how many
 * levels, and whether a date became a year or a day.
 */
const folderPreview = computed(() => {
  return previewFolderPath(
    props.integrationData?.data?.folder_path,
    props.form?.properties ?? [],
  )
})

const rootFolderPreview = computed(() => {
  const named = (props.integrationData?.data?.root_folder_name ?? '').trim()

  return named !== '' ? named : (props.form?.title ?? '')
})

</script>
