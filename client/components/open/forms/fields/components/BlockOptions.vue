<template>
  <!--
    Layout blocks (`nf-*`) use the same group order as input fields:
    General -> block content -> Advanced/PDF. Before this the panel was a flat
    stack with no section labels at all, so moving from a text field to a
    divider dropped the author into a different-looking editor.
  -->
  <div
    v-if="field"
    class="pb-4"
  >
    <FieldSettingsGroup
      id="general"
      first
      icon="i-heroicons-identification"
      :title="$t('editor.field_options.group_general')"
    >
      <text-input
        name="name"
        :form="field"
        :required="true"
        :label="$t('editor.block_options.block_name')"
      />

      <!--
        No `:form` here. `HiddenRequiredDisabled` renders a single root
        `OptionSelectorInput`, which declares `form` itself, so the attribute
        fell through and took over the control's value: it read `field.field_state`
        instead of the `hidden` flag, showed nothing as selected, and persisted a
        junk `field_state` key onto every layout block that was ever opened.
      -->
      <HiddenRequiredDisabled
        :field="field"
        :can-be-disabled="false"
        :can-be-hidden="true"
        :can-be-required="false"
      />

      <OptionSelectorInput
        v-if="!isFocused"
        v-model="field.width"
        name="width"
        :form="field"
        :label="$t('editor.block_options.block_width')"
        seamless
        :options="widthOptions"
        :multiple="false"
        :columns="6"
      />

      <!--
        nf-audio is deliberately absent: the player is a full-width flex row,
        so `text-align` cannot move it. Offering the control would be a
        switch that visibly does nothing. Placement is handled by the width
        selector above, which does work. It was briefly listed here anyway
        (an upstream port re-added it past this comment) and shipped four
        dead buttons on every audio block, because `ALIGNABLE_BLOCK_TYPES`
        excludes audio and PDFs drop the block entirely.
      -->
      <OptionSelectorInput
        v-if="ALIGNABLE_BLOCK_TYPES.includes(field.type)"
        v-model="field.align"
        name="align"
        class="w-2/3"
        :form="field"
        :label="$t('editor.block_options.text_alignment')"
        seamless
        :options="alignOptions"
        :multiple="false"
        :columns="4"
      />
    </FieldSettingsGroup>

    <!-- In PDF preview, surface PDF Display + width here, right after the
         default controls. In web preview the same section is rendered at
         the bottom (see below) so it doesn't crowd web-first controls. -->
    <PdfDisplayOptions v-if="isPdfPreview" primary :field="field" />

    <!--
      Same section as input fields get in FieldOptions.vue. It belongs here more
      than there: the toggle's own help text names terms of service, privacy
      policy and signature declaration as what it is for, and all three are
      layout text blocks. Until this was added the feature was unreachable for
      every one of its stated use cases, and owners resorted to asking the
      assistant in prose not to touch their terms — which is a request, not a
      guarantee. `FormChatEditor` reads `ai_locked` on any block regardless of
      type, so nothing behind this needed changing.
    -->
    <FieldSettingsGroup
      id="field-ai-lock"
      collapsible
      :default-open="false"
      icon="i-heroicons-lock-closed"
      :badge="field.ai_locked ? $t('editor.field_panel.ai_lock_badge') : null"
      :title="$t('editor.field_panel.ai_lock_title')"
      :description="$t('editor.field_panel.ai_lock_help')"
    >
      <ToggleSwitchInput
        v-model="field.ai_locked"
        name="ai_locked"
        :label="$t('editor.field_panel.ai_lock_label')"
        :help="$t('editor.field_panel.ai_lock_toggle_help')"
      />
    </FieldSettingsGroup>

    <!-- Focused Mode: Media settings (high priority under general) -->
    <BlockMediaOptions
      v-if="isFocused && field.type === 'nf-text'"
      :model="field"
      :form="form"
    />

    <FieldSettingsGroup
      v-if="contentGroup"
      id="block-content"
      :icon="contentGroup.icon"
      :title="contentGroup.title"
    >
      <rich-text-area-input
        v-if="field.type === 'nf-text'"
        :allow-fullscreen="true"
        name="content"
        :form="field"
        :label="$t('editor.block_options.content')"
        :required="false"
        enable-mentions
        :mentions="form.properties"
      />

      <template v-else-if="field.type === 'nf-page-break'">
        <text-input
          name="next_btn_text"
          :form="field"
          :label="$t('editor.block_options.next_button_label')"
          :required="true"
        />
        <text-input
          name="previous_btn_text"
          :form="field"
          :label="$t('editor.block_options.previous_button_label')"
          :help="$t('editor.block_options.previous_button_help')"
          :required="true"
        />
        <!--
          A break that opens no page looks identical to one that does, both in
          this panel and in the block list. Saying so here is the only point at
          which the author is looking at the break itself.
        -->
        <p
          v-if="inertReason"
          class="flex items-start gap-1.5 text-xs text-amber-700"
        >
          <UIcon
            name="i-heroicons-exclamation-triangle-20-solid"
            class="mt-0.5 size-4 shrink-0"
          />
          <span>{{ inertReason === PAGE_BREAK_TRAILING ? $t('editor.block_options.page_break_trailing_warning') : $t('editor.block_options.page_break_empty_warning') }}</span>
        </p>
      </template>

      <image-input
        v-else-if="field.type === 'nf-image'"
        name="image_block"
        :form="field"
        :label="$t('editor.block_options.upload_image')"
        :required="false"
      />

      <TextInput
        v-else-if="field.type === 'nf-video'"
        name="video_block"
        :form="field"
        dir="ltr"
        :label="$t('editor.block_options.video_url')"
        :help="$t('editor.block_options.video_url_help')"
      />

      <AudioInput
        v-else-if="field.type === 'nf-audio'"
        name="audio_block"
        :form="field"
        :label="$t('editor.block_options.upload_audio')"
        :help="$t('editor.block_options.upload_audio_help')"
        :required="false"
      />

      <CodeInput
        v-else-if="field.type === 'nf-code'"
        :key="String(customCodeContextAllowed)"
        :allow-fullscreen="true"
        name="content"
        :form="codeSettings"
        :disabled="!customCodeContextAllowed"
        :label="$t('editor.block_options.content')"
        :help="customCodeContextAllowed
          ? $t('editor.block_options.code_help')
          : $t(customDomainsOn ? 'editor.form_settings.custom_code.code_help_requires_domain' : 'editor.form_settings.custom_code.code_help_domains_off')"
      />
    </FieldSettingsGroup>


    <!-- PDF display rules: applies to structural blocks too (e.g. images,
         page breaks) so authors can hide static content from web or PDF.
         In PDF preview the same section is hoisted above (see top of
         template); only render once. -->
    <PdfDisplayOptions v-if="!isPdfPreview" :field="field" />
  </div>
</template>

<script setup>
import HiddenRequiredDisabled from './HiddenRequiredDisabled.vue'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import BlockMediaOptions from '~/components/open/forms/components/media/BlockMediaOptions.vue'
import PdfDisplayOptions from './PdfDisplayOptions.vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { resolveFormDirection } from '~/lib/forms/form-language.js'
import { ALIGNABLE_BLOCK_TYPES } from '~/lib/forms/blockAlignment.js'
import { inertPageBreakReason, PAGE_BREAK_TRAILING } from '~/lib/forms/pageBreaks.js'
import blocksTypes from '~/data/blocks_types.json'

const workingFormStore = useWorkingFormStore()
// Hoist the PDF Display section to the top of the panel when the author
// is staring at the PDF preview, so PDF-specific controls live next to
// the default controls instead of below all type-specific sections.
const isPdfPreview = computed(() => workingFormStore.previewMode === 'pdf')

const props = defineProps({
  field: {
    type: Object,
    required: false
  },
  form: {
    type: Object,
    required: false
  }
})

const { t } = useI18n()
const customDomainsOn = !!useFeatureFlag('custom_domains', false)

const customCodeVisible = computed(() => (
  !useFeatureFlag('self_hosted', false)
  || useFeatureFlag('custom_code.enable_self_hosted', false)
  || !!props.form?.custom_domain
))
const customCodeContextAllowed = computed(() => (
  !!props.form?.custom_domain
  || (useFeatureFlag('self_hosted', false) && useFeatureFlag('custom_code.enable_self_hosted', false))
))
const codeSettings = reactive({
  content: computed({
    get: () => props.field?.content,
    set: (value) => {
      if (!customCodeContextAllowed.value) {
        workingFormStore.showCustomCodeDisabledAlert()
        return
      }
      props.field.content = value
    },
  }),
})

const isFocused = computed(() => props.form?.presentation_style === 'focused')

const widthOptions = computed(() => [
  { name: 'full', label: t('editor.block_options.width_full') },
  { name: '3/4', label: '3/4' },
  { name: '2/3', label: '2/3' },
  { name: '1/2', label: '1/2' },
  { name: '1/3', label: '1/3' },
  { name: '1/4', label: '1/4' },
])

const alignOptions = computed(() => [
  { name: 'left', icon: 'i-heroicons-bars-3-bottom-left', tooltip: t('editor.block_options.align_left') },
  { name: 'center', icon: 'i-heroicons-bars-3', tooltip: t('editor.block_options.align_center') },
  { name: 'right', icon: 'i-heroicons-bars-3-bottom-right', tooltip: t('editor.block_options.align_right') },
  { name: 'justify', icon: 'i-heroicons-bars-4', tooltip: t('editor.block_options.align_justify') },
])

/**
 * The second group's label, taken from the block registry so it names the
 * block the author actually added ("Image", "Page break") rather than a
 * generic "Content". `nf-divider` has nothing to configure and so has no
 * second group at all.
 */
const contentGroup = computed(() => {
  const type = props.field?.type
  if (!type || type === 'nf-divider') return null
  if (type === 'nf-code' && !customCodeVisible.value) return null

  const meta = blocksTypes[type]
  if (!meta) return null

  return {
    title: meta.title || t('editor.block_options.content'),
    icon: meta.icon || 'i-heroicons-square-3-stack-3d',
  }
})

// Focused mode paginates per field, so a page break there is inert by design
// rather than by mistake and the warning would be noise.
const inertReason = computed(() => (
  isFocused.value ? null : inertPageBreakReason(props.form?.properties, props.field?.id)
))

watch(() => props.field?.width, (val) => {
  if (val === undefined || val === null) {
    props.field.width = 'full'
  }
}, { immediate: true })

// Seed the alignment control from the form's own direction. `layout_rtl` alone
// is not enough: forms imported or created before that flag existed carry
// Hebrew copy without it, and would have defaulted every block to left.
// Only blocks that actually expose the control are seeded — stamping `align`
// on a divider or an audio player writes a key no renderer reads and marks the
// form dirty for a setting the author was never shown.
watch(() => props.field?.align, (val) => {
  if (!ALIGNABLE_BLOCK_TYPES.includes(props.field?.type)) return
  if (val === undefined || val === null) {
    const isRtl = props.form?.layout_rtl || resolveFormDirection(props.form) === 'rtl'
    props.field.align = isRtl ? 'right' : 'left'
  }
}, { immediate: true })

onMounted(() => {
  if (props.field?.width === undefined || props.field?.width === null) {
    props.field.width = 'full'
  }
})
</script>
