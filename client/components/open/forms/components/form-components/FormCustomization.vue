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
    <!--
      Why the form looks the way it does, whenever the organisation has a
      brand: which parts of this form come from it, or that the form has its
      own design, with the way back to the brand and the way to the brand
      itself.
    -->
    <div
      v-if="brandActive"
      class="mx-4 mt-3 rounded-lg bg-brand-50/70 px-3 py-2 text-xs text-brand-800 ring-1 ring-inset ring-brand-200"
      :data-state="followedProperties.length ? 'follows' : 'own'"
      data-testid="design-brand-in-use"
    >
      <div class="flex items-start gap-2">
        <Icon
          name="i-lucide-building-2"
          class="mt-1.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <p
          class="min-w-0 flex-1 py-1 leading-relaxed"
          data-testid="design-brand-in-use-text"
        >
          {{ brandCardText }}
        </p>
        <button
          type="button"
          class="inline-flex min-h-8 shrink-0 items-center rounded px-1.5 font-medium text-brand-700 underline underline-offset-2 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          @click="openBrandSettings"
        >{{ isWorkspaceAdmin ? t('brand.editor.card_edit') : t('brand.editor.card_view') }}</button>
      </div>
      <UButton
        v-if="ownedBrandProperties.length"
        class="ms-6 mt-1 mb-1"
        size="xs"
        color="primary"
        variant="outline"
        icon="i-lucide-undo-2"
        :ui="{ leadingIcon: 'rtl:-scale-x-100' }"
        :label="t('brand.editor.card_follow_all')"
        data-testid="design-brand-follow-all"
        @click="followAllBrand"
      />
    </div>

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

      <!-- The picker shows the colour the form wears, the organisation's
           included. Reset is an action, not navigation: a real button,
           underlined so it is not identified by colour alone, and only there
           once the colour is actually off its default. With a brand in the
           picture it becomes the way back to the brand instead. -->
      <color-input
        name="color"
        :form="brandFields"
        :label="$t('editor.form_settings.customization.accent_color')"
      >
        <template #label>
          <BrandSourceLabel
            :label="$t('editor.form_settings.customization.accent_color')"
            native-for="color"
            :source="sourceOf('color')"
            :brand-sets="brandSets('color')"
            :can-reset="!formUsesDefault(form, 'color')"
            @follow="follow('color')"
            @reset="resetToDefault('color')"
          />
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
          <BrandSourceLabel
            :label="$t('editor.form_settings.customization.font')"
            native-for="font_family"
            :source="sourceOf('font_family')"
            :brand-sets="brandSets('font_family')"
            :can-reset="fontChoice !== DEFAULT_FONT_CHOICE"
            @follow="follow('font_family')"
            @reset="resetToDefault('font_family')"
          />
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

    <!--
      Page background (classic layout; a focused form shows it too until it
      has a cover photo). The questions always sit on their own solid card.
    -->
    <FieldSettingsGroup
      id="design-background"
      collapsible
      :default-open="false"
      :badge="backgroundBadge"
      icon="heroicons:photo-16-solid"
      :title="t('brand.background.title')"
    >
      <PageBackgroundEditor
        v-model="pageBackgroundModel"
        name="page_background"
        :label="t('brand.background.label')"
        :dark="form.dark_mode === 'dark'"
        :has-logo="Boolean(brandedForm?.logo_picture) && !form.cover_picture"
      >
        <template #label>
          <BrandSourceLabel
            :label="t('brand.background.label')"
            :source="sourceOf('page_background')"
            :brand-sets="brandSets('page_background')"
            @follow="follow('page_background')"
          />
        </template>
        <template #notes>
          <p
            v-if="pageBackgroundNote"
            class="flex items-start gap-1.5 rounded-lg bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600 ring-1 ring-inset ring-ink-200/80"
            data-testid="page-background-note"
          >
            <Icon
              name="i-heroicons-information-circle-16-solid"
              class="mt-0.5 size-3.5 shrink-0 text-ink-500"
              aria-hidden="true"
            />
            <span>{{ pageBackgroundNote }}</span>
          </p>
        </template>
      </PageBackgroundEditor>

      <ToggleSwitchInput
        v-if="pageBackgroundModel"
        v-model="pdfPaperFromBackground"
        name="pdf_paper_from_background"
        :disabled="formHasLetterhead"
        :label="t('brand.background.pdf_paper')"
        :help="formHasLetterhead ? t('brand.background.pdf_paper_letterhead') : t('brand.background.pdf_paper_help')"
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
        <div class="min-w-0 space-y-1">
          <ImageWithSettings :form="brandFields" name="logo_picture" :label="$t('editor.form_settings.customization.logo')" kind="logo" />
          <BrandSourceLabel
            :label="$t('editor.form_settings.customization.logo')"
            :show-label="false"
            :source="sourceOf('logo')"
            :brand-sets="brandSets('logo')"
            @follow="follow('logo')"
          />
        </div>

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

      <!-- One brand for every form: the way there, for whoever may set it. -->
      <div
        v-if="!brandActive && isWorkspaceAdmin"
        class="mt-4 flex items-start gap-3 rounded-lg bg-ink-50 px-3 py-2.5 ring-1 ring-inset ring-ink-200/80"
        data-testid="design-brand-setup"
      >
        <Icon
          name="i-lucide-building-2"
          class="mt-0.5 size-4 shrink-0 text-ink-500"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1 space-y-1">
          <p class="text-sm font-medium text-ink-800">
            {{ t('brand.editor.card_title') }}
          </p>
          <p class="text-xs leading-relaxed text-ink-600">
            {{ t('brand.editor.card_setup') }}
          </p>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          :label="t('brand.editor.card_set_up')"
          @click="openBrandSettings"
        />
      </div>
    </FieldSettingsGroup>

    <!--
      The PDF letterhead: the organisation's paper on every page. Part of
      "your brand instead of ours" (`remove_branding`, Lite and up).
    -->
    <FieldSettingsGroup
      id="design-letterhead"
      collapsible
      :default-open="false"
      :badge="letterheadBadge"
      :description="t('brand.letterhead.intro')"
      icon="heroicons:document-text-16-solid"
      :title="t('brand.letterhead.title')"
    >
      <template
        v-if="!canRemoveBranding"
        #badge
      >
        <ProTag
          feature="remove_branding"
          scenario="remove_branding"
          :allowed="false"
          :workspace="planWorkspace"
          :upgrade-modal-title="t('brand.letterhead.upgrade_title')"
        />
      </template>

      <LetterheadEditor
        v-model="letterheadModel"
        name="letterhead"
        :label="t('brand.letterhead.kind_label')"
        :logo="brandedForm?.logo_picture || ''"
        :logo-missing-help="t('brand.letterhead.logo_missing_form')"
        :default-name="organizationName"
        :rtl="form.layout_rtl !== false"
        :locked="!canRemoveBranding"
        :plan-workspace="planWorkspace"
        @upgrade="requestLetterheadUpgrade"
      >
        <template #label>
          <BrandSourceLabel
            :label="t('brand.letterhead.kind_label')"
            :source="sourceOf('letterhead')"
            :brand-sets="brandSets('letterhead')"
            @follow="follow('letterhead')"
          />
        </template>
      </LetterheadEditor>

      <LetterheadPreview
        v-if="canRemoveBranding && formHasLetterhead"
        class="mt-4"
        :form="brandedForm"
        :can-open-large="!isFocused"
        :note="t('brand.letterhead.preview_one_page')"
        @open-large="workingFormStore.setPreviewMode('pdf')"
      />

      <!--
        A letterhead made here can become the organisation's in one step:
        every form without its own then prints it, this one included.
      -->
      <div
        v-if="canShareLetterhead"
        class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-ink-50 px-3 py-2.5 ring-1 ring-inset ring-ink-200/80"
        data-testid="letterhead-share"
      >
        <p class="min-w-0 flex-1 basis-48 text-xs leading-relaxed text-ink-600">
          {{ t('brand.editor.letterhead_everywhere') }}
        </p>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-building-2"
          :loading="sharingLetterhead"
          :label="t('brand.editor.letterhead_everywhere_cta')"
          @click="shareLetterhead"
        />
      </div>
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
import { DEFAULT_COLOR, ensureSettingsObject } from "@/composables/forms/initForm"
import { patchPdfSettings, readPdfSetting } from "~/lib/forms/pdfSettings.js"
import PresentationStyleSwitch from "./PresentationStyleSwitch.vue"
import ImageWithSettings from "../media/ImageWithSettings.vue"
import BrandSourceLabel from "../design/BrandSourceLabel.vue"
import PageBackgroundEditor from "../design/PageBackgroundEditor.vue"
import LetterheadEditor from "../design/LetterheadEditor.vue"
import LetterheadPreview from "../design/LetterheadPreview.vue"
import { useWorkspaceBrand } from "~/composables/forms/useWorkspaceBrand.js"
import {
  BRAND_PROPERTIES,
  brandPropertySource,
  brandValue,
  followWorkspaceBrand,
  formUsesDefault,
  normalizeWorkspaceBrand,
  noteBrandChoice,
  organizationNameOf,
} from "~/lib/forms/workspace-brand.js"
import { useWorkspaces } from "~/composables/query/useWorkspaces.js"
import { handlePlanLimitError } from "~/composables/usePlanLimitUpgrade"
import { formPlanWorkspace, workspaceHasPlanFeature } from "~/lib/plan/feature-gates"
import { normalizePageBackground } from "~/lib/forms/page-background.js"
import { normalizeLetterhead } from "~/lib/forms/letterhead.js"
import {
  FORM_FONTS,
  FORM_TEXT_SIZES,
  curatedFontStack,
  curatedFormFont,
  normalizeFormTextSize,
} from "~/lib/forms/form-typography.js"


const { t, locale } = useI18n()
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
  The organisation's brand (lib/forms/workspace-brand.js).

  A form left on Formy's default for a brand property wears the brand's value
  instead, live. The controls show what the form wears; picking anything makes
  it the form's own choice, and "back to the organisation's brand" undoes that.
  Nothing here copies the brand into the form, so changing the brand later
  still restyles every form that follows it.

  `activeBrand` is what forms wear now (null unless the plan includes it);
  choices are recorded against the saved brand, so a form that kept Formy's
  default on purpose still keeps it after a lapse and a renewal.
*/
const { workspaceFor, brandForm } = useWorkspaceBrand()
const { openWorkspaceSettings } = useAppModals()
const formWorkspace = computed(() => workspaceFor(form.value) || workspace.value || null)
const activeBrand = computed(() => formWorkspace.value?.brand ?? null)
const savedBrand = computed(() => formWorkspace.value?.settings?.brand ?? null)
const isWorkspaceAdmin = computed(() => formWorkspace.value?.is_admin === true)
const brandedForm = computed(() => brandForm(form.value))

const brandActive = computed(() => BRAND_PROPERTIES.some(property => brandValue(activeBrand.value, property) !== null))
const sourceOf = property => brandPropertySource(form.value, activeBrand.value, property)
const brandSets = property => brandValue(activeBrand.value, property) !== null
const followedProperties = computed(() => BRAND_PROPERTIES.filter(property => sourceOf(property) === 'workspace'))
const ownedBrandProperties = computed(() => BRAND_PROPERTIES.filter(property => brandSets(property) && sourceOf(property) === 'form'))

// "The logo, color and font come from the organization brand", in the
// interface language's own list form.
const brandCardText = computed(() => {
  const followed = followedProperties.value
  if (!followed.length) return t('brand.editor.card_own')
  const names = followed.map(property => t(`brand.editor.property.${property}`))
  let list = names.join(', ')
  try {
    list = new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(names)
  } catch {
    // An engine without Intl.ListFormat keeps the plain comma list.
  }
  return t(followed.length === 1 ? 'brand.editor.card_follows_one' : 'brand.editor.card_follows_many', { list })
})

const choose = property => noteBrandChoice(form.value, savedBrand.value, property)
const follow = property => followWorkspaceBrand(form.value, property)

// One step back to the brand for everything the form styled on its own: one
// history step, so one undo restores all of it.
const followAllBrand = () => {
  const properties = ownedBrandProperties.value
  if (!properties.length) return
  workingFormStore.flushHistory?.()
  properties.forEach(follow)
  workingFormStore.flushHistory?.()
  useAlert().success(t('brand.editor.followed_all_hint'), 10000, {
    title: t('brand.editor.followed_all'),
    actions: [{
      label: t('brand.editor.followed_all_undo'),
      icon: 'i-material-symbols-undo',
      onClick: () => workingFormStore.undo?.(),
    }],
  })
}
const resetToDefault = (property) => {
  if (property === 'color') form.value.color = DEFAULT_COLOR
  if (property === 'font_family') form.value.font_family = null
  choose(property)
}

const openBrandSettings = () => openWorkspaceSettings('brand')

// Inputs bound by name read and write through this, so they show the value
// the form wears and record what the author picks.
const brandFields = reactive({
  color: computed({
    get: () => brandedForm.value?.color || DEFAULT_COLOR,
    set: (value) => {
      form.value.color = value
      choose('color')
    },
  }),
  logo_picture: computed({
    get: () => brandedForm.value?.logo_picture || null,
    set: (value) => {
      form.value.logo_picture = value || null
      choose('logo')
    },
  }),
  logo_settings: computed({
    get: () => form.value?.logo_settings,
    set: (value) => { form.value.logo_settings = value },
  }),
  presentation_style: computed(() => form.value?.presentation_style),
})

const pageBackgroundModel = computed({
  get: () => {
    const own = form.value?.settings?.page_background
    if (normalizePageBackground(own)) return own
    return sourceOf('page_background') === 'workspace' ? brandValue(activeBrand.value, 'page_background') : null
  },
  set: (value) => {
    ensureSettingsObject(form.value)
    const settings = { ...form.value.settings }
    if (value) settings.page_background = value
    else delete settings.page_background
    form.value.settings = settings
    choose('page_background')
  },
})

const pageBackgroundNote = computed(() => {
  if (!pageBackgroundModel.value) return ''
  if (form.value?.transparent_background) return t('brand.background.note_transparent')
  if (isFocused.value && form.value?.cover_picture) return t('brand.background.note_focused_cover')
  return ''
})

const pdfPaperFromBackground = computed({
  get: () => readPdfSetting(form.value, 'paper_from_background', false) === true,
  set: (value) => {
    form.value.pdf_settings = patchPdfSettings(form.value, { paper_from_background: Boolean(value) })
  },
})

/*
  The letterhead lives in `pdf_settings`. While the author types, the raw
  value is kept (trailing spaces and all); the renderers tidy it on print.
*/
const letterheadModel = computed({
  get: () => {
    const own = form.value?.pdf_settings?.letterhead
    if (normalizeLetterhead(own)) return own
    return sourceOf('letterhead') === 'workspace' ? brandValue(activeBrand.value, 'letterhead') : null
  },
  set: (value) => {
    const current = form.value.pdf_settings
    const bag = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {}
    if (value) bag.letterhead = value
    else delete bag.letterhead
    form.value.pdf_settings = bag
    choose('letterhead')
  },
})

const formHasLetterhead = computed(() => (
  !form.value?.document_template
  && Boolean(normalizeLetterhead(brandedForm.value?.pdf_settings?.letterhead))
))

// A guess for a new letterhead's name line, unless the workspace still has
// its generic first name ("my workspace" says nothing on paper).
const organizationName = computed(() => organizationNameOf(formWorkspace.value))

/*
  "Use this letterhead in every form": it becomes the organisation's, and this
  form follows it like the rest. Asked first, since it reaches every form.
*/
const alert = useAlert()
const { saveBrand } = useWorkspaces()
const sharingLetterhead = ref(false)

const canShareLetterhead = computed(() => {
  if (!isWorkspaceAdmin.value || !canRemoveBranding.value || form.value?.document_template) return false
  if (!workspaceHasPlanFeature(formWorkspace.value, 'remove_branding')) return false
  const own = normalizeLetterhead(form.value?.pdf_settings?.letterhead)
  if (!own) return false
  return JSON.stringify(own) !== JSON.stringify(brandValue(activeBrand.value, 'letterhead'))
})

const shareLetterhead = () => {
  const target = formWorkspace.value
  const own = normalizeLetterhead(form.value?.pdf_settings?.letterhead)
  if (!target || !own || sharingLetterhead.value) return
  alert.confirm(t('brand.editor.letterhead_everywhere_confirm'), () => {
    sharingLetterhead.value = true
    const saved = normalizeWorkspaceBrand(savedBrand.value)
    return saveBrand(target.id, {
      logo_picture: saved?.logo_picture ?? null,
      color: saved?.color ?? null,
      font_family: saved?.font_family ?? null,
      page_background: saved?.page_background ?? null,
      letterhead: own,
    })
      .then(() => {
        follow('letterhead')
        alert.success(t('brand.editor.letterhead_everywhere_done'))
      })
      .catch((error) => {
        if (handlePlanLimitError(error)) return
        alert.error(t('brand.workspace.save_failed'))
      })
      .finally(() => {
        sharingLetterhead.value = false
      })
  }, null, 10000, {
    title: t('brand.editor.letterhead_everywhere_title'),
    successLabel: t('brand.editor.letterhead_everywhere_cta'),
    failureLabel: t('common.cancel'),
  })
}

const { requestUpgrade: requestLetterheadUpgrade } = usePlanFeatureGate('remove_branding', {
  workspace: planWorkspace,
  modalTitle: () => t('brand.letterhead.upgrade_title'),
  modalDescription: () => t('brand.letterhead.upgrade_description'),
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
    return curatedFormFont(brandedForm.value?.font_family)?.value ?? DEFAULT_FONT_CHOICE
  },
  set: (value) => {
    form.value.font_family = value === DEFAULT_FONT_CHOICE ? null : value
    choose('font_family')
  },
})

const fontOptions = computed(() => {
  const options = FORM_FONTS.map(font => ({
    name: font.value ?? DEFAULT_FONT_CHOICE,
    label: t(`editor.form_settings.customization.font_${font.key}`),
    tooltip: t(`editor.form_settings.customization.font_${font.key}_hint`),
    sample: 'שלום',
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

const backgroundBadge = computed(() => countChanged([
  Boolean(normalizePageBackground(form.value?.settings?.page_background)),
  pdfPaperFromBackground.value,
]))

const letterheadBadge = computed(() => countChanged([
  Boolean(normalizeLetterhead(form.value?.pdf_settings?.letterhead)),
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
