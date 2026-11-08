<template>
  <!--
    Formy: the Design tab.

    This panel used to render every appearance control the product has — style,
    theme, colour, colour mode, size, roundness, width, logo, cover, branding
    and six behaviour switches — as one flat, always-open scroll. Seventeen
    controls landed at once, so the tab read as a settings dump rather than as
    a place to make a form look right, and the two decisions that actually
    change how a form looks (style and colour) sat in the same visual register
    as "focus the first input".

    It now opens on the four decisions that matter and folds the rest. A folded
    group is not a black box: each one carries a count of the settings the
    author has moved off their default, so "nothing in here" and "three things
    in here" are distinguishable without opening it. The open/closed choice is
    remembered per group by FieldSettingsGroup, so an author who lives in
    Branding never re-opens it.
  -->
  <div class="pb-4">
    <FieldSettingsGroup
      id="design-appearance"
      first
      icon="heroicons:paint-brush-16-solid"
      :title="$t('editor.form_settings.customization.basic_appearance')"
    >
      <PresentationStyleSwitch />

      <select-input
        name="theme"
        :options="[
          { name: $t('editor.form_settings.customization.theme_default'), value: 'default' },
          { name: $t('editor.form_settings.customization.theme_notion'), value: 'notion' },
          { name: $t('editor.form_settings.customization.theme_simple'), value: 'simple' },
          { name: $t('editor.form_settings.customization.theme_minimal'), value: 'minimal' },
          { name: $t('editor.form_settings.customization.theme_transparent'), value: 'transparent' }
        ]"
        :form="form"
        :label="$t('editor.form_settings.customization.form_theme')"
      />

      <color-input
        name="color"
        :form="form"
        :label="$t('editor.form_settings.customization.accent_color')"
      >
        <template #label>
          <span class="inline-flex flex-wrap items-baseline gap-x-1.5">
            <InputLabel
              label=""
              native-for="color"
            >{{ $t('editor.form_settings.customization.accent_color') }}</InputLabel>
            <!-- Reset is an action, not navigation: a real button, underlined so
                 it is not identified by colour alone. It only appears once the
                 colour is actually off its default — a permanently visible
                 "reset" beside an untouched control is an instruction to undo
                 something nobody did. -->
            <button
              v-if="form.color !== DEFAULT_COLOR"
              type="button"
              class="inline-flex min-h-6 items-center rounded px-1 text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              @click="form.color = DEFAULT_COLOR"
            >{{ $t('editor.form_settings.customization.reset') }}</button>
          </span>
        </template>
      </color-input>

      <!-- The PDF pipeline printed a fixed near-black accent regardless of this
           colour, so the picker above looked like it did nothing on paper. It is
           a toggle rather than automatic because every existing form already has
           a colour (the column defaults to blue), and deriving it unconditionally
           would have repainted every customer's PDF at once.

           It stays beside the picker — that is where an author is standing when
           they wonder why their brand colour is missing from the printout — but
           the four-line explanation that used to sit under it is now behind the
           label's own hint, so the paragraph no longer outweighs the control. -->
      <ToggleSwitchInput
        v-model="pdfAccentFromBrand"
        name="pdf_accent_from_brand"
        :label="$t('editor.form_settings.customization.pdf_accent')"
        :help="pdfAccentFromBrand ? $t('editor.form_settings.customization.pdf_accent_help') : ''"
      />

      <OptionSelectorInput
        v-model="form.dark_mode"
        :form="form"
        name="dark_mode"
        :label="$t('editor.form_settings.customization.color_mode')"
        :options="[
          { name: 'auto', label: $t('editor.form_settings.customization.mode_system'), icon: 'i-heroicons-computer-desktop' },
          { name: 'light', label: $t('editor.form_settings.customization.mode_light'), icon: 'i-heroicons-sun' },
          { name: 'dark', label: $t('editor.form_settings.customization.mode_dark'), icon: 'i-heroicons-moon' },
        ]"
        :multiple="false"
        :columns="3"
      />
    </FieldSettingsGroup>

    <!--
      Text: the two decisions an owner means when they ask for "bigger letters"
      or "a different font". Open, not folded — "how do I make the text
      bigger" is one of the first things owners look for, and it should not
      sit behind a group whose title says nothing about text.
    -->
    <FieldSettingsGroup
      id="design-text"
      icon="heroicons:language-16-solid"
      :title="$t('editor.form_settings.customization.text_section')"
    >
      <OptionSelectorInput
        v-model="textSize"
        name="text_size"
        seamless
        :label="$t('editor.form_settings.customization.text_size')"
        :help="$t('editor.form_settings.customization.text_size_help')"
        :options="textSizeOptions"
        :multiple="false"
        :columns="4"
        data-testid="form-text-size"
      >
        <template #icon="{ option }">
          <span
            class="flex h-7 items-end justify-center font-semibold leading-none text-current"
            :style="{ fontSize: option.sampleSize }"
            aria-hidden="true"
          >א</span>
        </template>
      </OptionSelectorInput>

      <OptionSelectorInput
        v-model="fontChoice"
        name="font_family"
        :label="$t('editor.form_settings.customization.font')"
        :options="fontOptions"
        :multiple="false"
        :columns="3"
        :help="$t('editor.form_settings.customization.font_help')"
        data-testid="form-font-family"
      >
        <template #label>
          <span class="inline-flex flex-wrap items-baseline gap-x-1.5">
            <InputLabel
              label=""
              native-for="font_family"
            >{{ $t('editor.form_settings.customization.font') }}</InputLabel>
            <button
              v-if="fontChoice !== DEFAULT_FONT_CHOICE"
              type="button"
              class="inline-flex min-h-6 items-center rounded px-1 text-xs font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
              @click="fontChoice = DEFAULT_FONT_CHOICE"
            >{{ $t('editor.form_settings.customization.reset') }}</button>
          </span>
        </template>
        <template #icon="{ option }">
          <span
            class="flex h-7 items-center justify-center text-xl font-medium leading-none text-current"
            :style="{ fontFamily: option.sampleFamily }"
            aria-hidden="true"
          >{{ option.sample }}</span>
        </template>
      </OptionSelectorInput>
    </FieldSettingsGroup>

    <FieldSettingsGroup
      id="design-layout"
      collapsible
      :default-open="false"
      :badge="layoutBadge"
      icon="heroicons:rectangle-stack-16-solid"
      :title="$t('editor.form_settings.customization.layout_sizing')"
    >
      <div class="grid grid-cols-2 gap-4">
        <OptionSelectorInput
          seamless
          :label="$t('editor.form_settings.customization.input_size')"
          v-model="form.size"
          :form="form"
          name="size"
          :options="[
            { name: 'sm', label: $t('editor.form_settings.customization.size_s')},
            { name: 'md', label: $t('editor.form_settings.customization.size_m') },
            { name: 'lg', label: $t('editor.form_settings.customization.size_l') },
          ]"
          :multiple="false"
          :columns="3"
        />
        <OptionSelectorInput
          v-if="form.theme !== 'transparent'"
          :label="$t('editor.form_settings.customization.input_roundness')"
          v-model="form.border_radius"
          seamless
          :form="form"
          name="border_radius"
          :options="[
            { name: 'none', icon: 'i-tabler-border-corner-square' },
            { name: 'small', icon: 'i-tabler-border-corner-rounded' },
            { name: 'full', icon: 'i-tabler-border-corner-pill' },
          ]"
          :multiple="false"
          :columns="3"
        />
      </div>

      <OptionSelectorInput
        v-model="form.width"
        :label="$t('editor.form_settings.customization.form_width')"
        :form="form"
        name="width"
        seamless
        v-if="!isFocused"
        :options="[
          { name: 'centered', label: $t('editor.form_settings.customization.width_centered') },
          { name: 'full', label: $t('editor.form_settings.customization.width_full') },
        ]"
        :multiple="false"
        :columns="2"
        class="w-2/3"
      />
    </FieldSettingsGroup>

    <FieldSettingsGroup
      id="design-branding"
      collapsible
      :default-open="false"
      :badge="brandingBadge"
      icon="heroicons:tag-16-solid"
      :title="$t('editor.form_settings.customization.branding')"
    >
      <div class="grid grid-cols-2 gap-4">
        <ImageWithSettings :form="form" name="logo_picture" :label="$t('editor.form_settings.customization.logo')" kind="logo" />

        <ImageWithSettings :form="form" name="cover_picture" :label="isFocused ? $t('editor.form_settings.customization.cover_background') : $t('editor.form_settings.customization.cover_image')" kind="cover" />
      </div>

      <toggle-switch-input
        name="no_branding"
        :form="brandingSettings"
      >
        <template #label>
          <InputLabel
            :label="$t('editor.form_settings.customization.hide_branding')"
            :native-for="'no_branding'"
            class="text-sm font-medium!"
          />
          <pro-tag
            feature="remove_branding"
            scenario="remove_branding"
            :allowed="canRemoveBranding"
            :workspace="planWorkspace"
            :upgrade-modal-title="$t('editor.form_settings.customization.hide_branding_upgrade')"
            class="-mt-1"
          />
        </template>
      </toggle-switch-input>
    </FieldSettingsGroup>

    <FieldSettingsGroup
      id="design-advanced"
      collapsible
      :default-open="false"
      :badge="advancedBadge"
      icon="heroicons:cog-6-tooth-16-solid"
      :title="$t('editor.form_settings.customization.advanced_options')"
    >
      <toggle-switch-input
        v-if="isFocused"
        v-model="navigationArrows"
        name="settings.navigation_arrows"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.show_navigation_arrows')"
      />
      <toggle-switch-input
        v-if="isFocused && autoNextEnabled"
        v-model="autoNext"
        name="settings.auto_next"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.auto_next')"
      />
      <toggle-switch-input
        name="show_progress_bar"
        :form="form"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.show_progress_bar')"
        :help="
          form.show_progress_bar
            ? $t('editor.form_settings.customization.progress_bar_help')
            : ''
        "
      />
      <toggle-switch-input
        name="transparent_background"
        :form="form"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.transparent_background')"
        :help="$t('editor.form_settings.customization.transparent_background_help')"
      />
      <toggle-switch-input
        name="confetti_on_submission"
        :form="form"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.confetti')"
        @update:model-value="onChangeConfettiOnSubmission"
      />
      <ToggleSwitchInput
        name="auto_focus"
        :form="form"
        class="field-setting-toggle"
        :label="$t('editor.form_settings.customization.auto_focus')"
      />
    </FieldSettingsGroup>
  </div>
</template>

<script setup>
import FieldSettingsGroup from "~/components/open/forms/fields/components/FieldSettingsGroup.vue"
import { useWorkingFormStore } from "../../../../../stores/working_form"
import ProTag from "~/components/app/ProTag.vue"
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { DEFAULT_COLOR, ensureSettingsObject } from "@/composables/forms/initForm"
import { patchPdfSettings, readPdfSetting } from "~/lib/forms/pdfSettings.js"
import PresentationStyleSwitch from "./PresentationStyleSwitch.vue"
import ImageWithSettings from "../media/ImageWithSettings.vue"
import {
  FORM_FONTS,
  FORM_TEXT_SIZES,
  curatedFontStack,
  curatedFormFont,
  normalizeFormTextSize,
} from "~/lib/forms/form-typography.js"


const { t } = useI18n()
const workingFormStore = useWorkingFormStore()
const form = storeToRefs(workingFormStore).content
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))
const isMounted = ref(false)
const confetti = useConfetti()

const {
  isAllowed: canRemoveBranding,
  requestUpgrade: requestRemoveBrandingUpgrade,
} = usePlanFeatureGate('remove_branding', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.customization.hide_branding_upgrade'),
})

const brandingSettings = reactive({
  no_branding: computed({
    get: () => form.value.no_branding,
    set: (value) => onChangeNoBranding(value),
  }),
})

/*
  Text size and font (lib/forms/form-typography.js).

  Text size is offered as four plain words with a letter drawn at each size,
  so the effect is legible before anything is clicked; the preview beside the
  panel shows the real result the moment one is picked.

  Font options draw a sample in their own face. The faces are self-hosted in
  css/fonts.css, so a Hebrew sample fetches only that face's Hebrew subset.
*/
const textSize = computed({
  get: () => normalizeFormTextSize(form.value?.text_size),
  set: (value) => { form.value.text_size = normalizeFormTextSize(value) },
})

const TEXT_SIZE_SAMPLE_PX = { sm: 13, md: 15, lg: 18, xl: 21 }
const textSizeOptions = computed(() => FORM_TEXT_SIZES.map(size => ({
  name: size,
  label: t(`editor.form_settings.customization.text_size_${size}`),
  sampleSize: `${TEXT_SIZE_SAMPLE_PX[size]}px`,
})))

const DEFAULT_FONT_CHOICE = 'default'
const legacyFontFamily = computed(() => {
  const value = form.value?.font_family
  return typeof value === 'string' && value.trim() && !curatedFormFont(value) ? value : null
})

const fontChoice = computed({
  get: () => {
    if (legacyFontFamily.value) return legacyFontFamily.value
    return curatedFormFont(form.value?.font_family)?.value ?? DEFAULT_FONT_CHOICE
  },
  set: (value) => {
    form.value.font_family = value === DEFAULT_FONT_CHOICE ? null : value
  },
})

const fontOptions = computed(() => {
  const options = FORM_FONTS.map(font => ({
    name: font.value ?? DEFAULT_FONT_CHOICE,
    label: t(`editor.form_settings.customization.font_${font.key}`),
    tooltip: t(`editor.form_settings.customization.font_${font.key}_hint`),
    sample: 'אבג',
    sampleFamily: curatedFontStack(font),
  }))
  // A family saved before the list existed stays selectable, so opening the
  // panel never silently changes a form's font.
  if (legacyFontFamily.value) {
    options.push({
      name: legacyFontFamily.value,
      label: legacyFontFamily.value,
      tooltip: t('editor.form_settings.customization.font_legacy_hint'),
      sample: 'Aa',
      sampleFamily: `"${legacyFontFamily.value.replace(/["\\]/g, '')}", sans-serif`,
    })
  }
  return options
})

const isFocused = computed(() => form.value?.presentation_style === 'focused')
const autoNextEnabled = useFeatureFlag('upstream_v2.auto_next', false)

// Match the renderer's defaults without turning a visit to Design into an edit.
const settingModel = key => computed({
  get: () => form.value.settings?.[key] !== false,
  set: (value) => {
    ensureSettingsObject(form.value)
    form.value.settings[key] = value
  },
})
const navigationArrows = settingModel('navigation_arrows')
const autoNext = settingModel('auto_next')

/*
  Folded-group badges.

  A collapsed group that says nothing about its contents makes an author open
  all three to find the one they touched. Each badge counts the settings inside
  that differ from the form defaults, so the panel can stay closed and still
  answer "did I change anything in here?" at a glance. `null` renders nothing —
  an untouched group carries no pill rather than a "0".
*/
/*
  A badge is a promise that something in the folded group has been moved off its
  default. That means "not set at all" has to read as default, not as changed:
  a form loaded before `setFormDefaults` fills it in — or one saved by an older
  version of the app — has `size` and `border_radius` undefined, and a naive
  `!== 'md'` would light up all three folded groups on a form nobody has
  touched. Booleans are compared against the value that actually represents a
  departure (an explicit `false` for defaults-on, an explicit `true` for
  defaults-off) for the same reason.
*/
const differsFrom = (value, defaultValue) =>
  value !== undefined && value !== null && value !== defaultValue

const countChanged = (entries) => {
  const changed = entries.filter(Boolean).length
  return changed || null
}

const layoutBadge = computed(() => countChanged([
  differsFrom(form.value?.size, 'md'),
  form.value?.theme !== 'transparent' && differsFrom(form.value?.border_radius, 'small'),
  !isFocused.value && differsFrom(form.value?.width, 'centered'),
]))

const brandingBadge = computed(() => countChanged([
  Boolean(form.value?.logo_picture),
  Boolean(form.value?.cover_picture),
  form.value?.no_branding === true,
]))

const advancedBadge = computed(() => countChanged([
  isFocused.value && navigationArrows.value !== true,
  isFocused.value && autoNextEnabled && autoNext.value !== true,
  form.value?.show_progress_bar === false,
  form.value?.transparent_background === true,
  form.value?.confetti_on_submission === true,
  form.value?.auto_focus === false,
]))

/**
 * "Use this colour in the PDF too", persisted in the `pdf_settings` JSON
 * column rather than alongside the other appearance columns.
 *
 * Storage and placement deliberately disagree: the key belongs with the rest
 * of the PDF settings, but the decision belongs next to the colour picker,
 * which is where an author is standing when they wonder why their brand colour
 * is missing from the printout.
 */
const pdfAccentFromBrand = computed({
  get: () => readPdfSetting(form.value, 'accent_from_brand', false) === true,
  set: (value) => {
    form.value.pdf_settings = patchPdfSettings(form.value, { accent_from_brand: Boolean(value) })
  },
})

onMounted(() => {
  isMounted.value = true
})

const onChangeConfettiOnSubmission = (val) => {
  if (isMounted.value && val) {
    confetti.play()
  }
}

const onChangeNoBranding = (val) => {
  if (val && !canRemoveBranding.value) {
    requestRemoveBrandingUpgrade()
    return
  }
  form.value.no_branding = val
}
</script>
