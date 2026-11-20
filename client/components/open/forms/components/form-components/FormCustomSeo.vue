<template>
  <VForm size="sm">
    <div class="space-y-5">
      <!-- ============================ Header ============================ -->
      <SettingsTabHeader
        :description="t('editor.form_settings.seo.description')"
        help-article="how-do-i-add-custom-seo-settings-to-my-forms-url-preview-1v9y9a"
      >
        <template #badge>
          <ProTag
            feature="seo_meta"
            scenario="seo_meta"
            :allowed="canUseSeo"
            :workspace="planWorkspace"
            :upgrade-modal-title="t('editor.form_settings.seo.upgrade_title')"
            :upgrade-modal-description="t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel })"
          />
        </template>
      </SettingsTabHeader>

      <!-- ========================= Readiness bar ========================= -->
      <section
        class="surface-panel-soft rounded-2xl p-4"
      >
        <div class="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div class="flex items-center gap-3">
            <div class="relative h-14 w-14 shrink-0">
              <svg class="h-full w-full -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3.5"
                  class="text-ink-100"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3.5"
                  stroke-linecap="round"
                  :stroke-dasharray="RING_CIRCUMFERENCE"
                  :stroke-dashoffset="ringOffset"
                  :class="ringColorClass"
                  class="transition-all duration-500"
                />
              </svg>
              <span
                class="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums"
                :class="ringTextClass"
                dir="ltr"
              >{{ score.score }}%</span>
            </div>
            <div class="min-w-0">
              <p class="text-sm font-semibold text-ink-900">
                {{ t('editor.form_settings.seo.readiness_title') }}
              </p>
              <p class="mt-0.5 text-xs text-ink-500">
                {{ score.score === 100
                  ? t('editor.form_settings.seo.readiness_complete')
                  : t('editor.form_settings.seo.readiness_progress', { done: score.done, total: score.total }) }}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap gap-1.5 sm:ms-auto sm:justify-end">
            <button
              v-for="item in checklist"
              :key="item.id"
              type="button"
              :data-seo-check="item.id"
              :data-seo-check-status="item.status"
              class="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium t-fast hover:shadow-xs"
              :class="chipClass(item.status)"
              @click="focusField(item.field)"
            >
              <UIcon :name="chipIcon(item.status)" class="h-3.5 w-3.5" />
              {{ t(`editor.form_settings.seo.checks.${item.id}.${item.status}`) }}
            </button>
          </div>
        </div>
      </section>

      <!-- ====================== Fields + live preview ====================== -->
      <div class="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div class="order-2 min-w-0 flex-1 space-y-5 lg:order-1">
          <!-- ---------------------- Card: the message ---------------------- -->
          <SettingsSection
            icon="i-heroicons-chat-bubble-left-right"
            :title="t('editor.form_settings.seo.card_message_title')"
            :description="t('editor.form_settings.seo.card_message_description')"
          >
            <template #actions>
              <UButton
                size="xs"
                variant="soft"
                color="primary"
                icon="i-heroicons-sparkles"
                :disabled="!hasSuggestion"
                :label="t('editor.form_settings.seo.autofill')"
                @click="applySuggestion"
              />
            </template>

            <PlanFeatureGate
              feature="seo_meta"
              :allowed="canUseSeo"
              :workspace="planWorkspace"
              :label="t('editor.form_settings.seo.page_title')"
              :upgrade-modal-title="t('editor.form_settings.seo.upgrade_title')"
              :upgrade-modal-description="t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel })"
            >
              <TextInput
                :form="seoSettings"
                name="page_title"
                :max-char-limit="SEO_TITLE.hardMax"
                :label="t('editor.form_settings.seo.page_title')"
                :placeholder="suggestion.page_title || t('editor.form_settings.seo.page_title_placeholder')"
                wrapper-class="mb-0"
              >
                <template #help>
                  <SeoCharacterMeter
                    :meter="titleMeter"
                    label-key="editor.form_settings.seo.meter.title"
                  />
                </template>
              </TextInput>
            </PlanFeatureGate>

            <PlanFeatureGate
              feature="seo_meta"
              :allowed="canUseSeo"
              :workspace="planWorkspace"
              :label="t('editor.form_settings.seo.page_description')"
              :upgrade-modal-title="t('editor.form_settings.seo.upgrade_title')"
              :upgrade-modal-description="t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel })"
            >
              <TextAreaInput
                :form="seoSettings"
                name="page_description"
                :max-char-limit="SEO_DESCRIPTION.hardMax"
                :label="t('editor.form_settings.seo.page_description')"
                :placeholder="suggestion.page_description || t('editor.form_settings.seo.page_description_placeholder')"
                wrapper-class="mb-0"
              >
                <template #help>
                  <SeoCharacterMeter
                    :meter="descriptionMeter"
                    :empty-label="descriptionEmptyLabel"
                    label-key="editor.form_settings.seo.meter.description"
                  />
                </template>
              </TextAreaInput>
            </PlanFeatureGate>
          </SettingsSection>

          <!-- ------------------------ Card: images ------------------------ -->
          <SettingsSection
            icon="i-heroicons-photo"
            :title="t('editor.form_settings.seo.card_images_title')"
            :description="t('editor.form_settings.seo.card_images_description')"
          >
            <div class="grid gap-4 sm:grid-cols-2">
              <div data-seo-field="page_thumbnail">
                <PlanFeatureGate
                  feature="seo_meta"
                  :allowed="canUseSeo"
                  :workspace="planWorkspace"
                  :label="t('editor.form_settings.seo.thumbnail')"
                  :upgrade-modal-title="t('editor.form_settings.seo.upgrade_title')"
                  :upgrade-modal-description="t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel })"
                >
                  <ImageInput
                    :key="String(canUseSeo)"
                    :form="seoSettings"
                    name="page_thumbnail"
                    :label="t('editor.form_settings.seo.thumbnail')"
                    :help="t('editor.form_settings.seo.thumbnail_help')"
                    wrapper-class="mb-0"
                  />
                </PlanFeatureGate>
                <p
                  v-if="imageWarning"
                  class="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-600"
                >
                  <UIcon name="i-heroicons-exclamation-triangle" class="mt-px h-3.5 w-3.5 shrink-0" />
                  <span>{{ imageWarning }}</span>
                </p>
                <p
                  v-else-if="imageDimensions && seoMeta.page_thumbnail"
                  class="mt-1.5 flex items-center gap-1.5 text-[11px] text-emerald-600"
                >
                  <UIcon name="i-heroicons-check-circle" class="h-3.5 w-3.5 shrink-0" />
                  <span dir="ltr">{{ imageDimensions.width }}x{{ imageDimensions.height }}px</span>
                </p>
              </div>

              <div data-seo-field="page_favicon">
                <PlanFeatureGate
                  feature="seo_meta"
                  :allowed="canUseSeo"
                  :workspace="planWorkspace"
                  :label="t('editor.form_settings.seo.favicon')"
                  :upgrade-modal-title="t('editor.form_settings.seo.upgrade_title')"
                  :upgrade-modal-description="t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel })"
                >
                  <ImageInput
                    :key="String(canUseSeo)"
                    :form="seoSettings"
                    name="page_favicon"
                    :label="t('editor.form_settings.seo.favicon')"
                    :help="t('editor.form_settings.seo.favicon_help')"
                    wrapper-class="mb-0"
                  />
                </PlanFeatureGate>
              </div>
            </div>
          </SettingsSection>

          <!-- -------------------- Card: address & search -------------------- -->
          <SettingsSection
            icon="i-heroicons-link"
            :title="t('editor.form_settings.seo.card_address_title')"
            :description="t('editor.form_settings.seo.card_address_description')"
          >

            <div
              v-if="shareUrl"
              class="mt-3 flex items-center gap-2 rounded-xl border border-ink-200/80 bg-white px-3 py-2"
            >
              <UIcon name="i-heroicons-globe-alt" class="h-4 w-4 shrink-0 text-ink-400" />
              <span class="min-w-0 flex-1 truncate text-xs text-ink-700" dir="ltr">{{ shareUrl }}</span>
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
                :aria-label="t('editor.form_settings.seo.copy_link')"
                @click="copyShareUrl"
              />
              <UButton
                size="xs"
                variant="ghost"
                color="neutral"
                icon="i-heroicons-arrow-top-right-on-square"
                :to="shareUrl"
                target="_blank"
                :aria-label="t('editor.form_settings.seo.open_link')"
              />
            </div>

            <PlanFeatureGate
              v-if="hasCustomDomains"
              scenario="custom_domain"
              :allowed="canUseCustomDomain || !!form.custom_domain"
              :workspace="planWorkspace"
              :label="t('editor.form_settings.seo.form_domain')"
              class="mt-4 max-w-xs"
            >
              <SelectInput
                :key="String(canUseCustomDomain)"
                :form="domainSettings"
                :clearable="true"
                :disabled="customDomainOptions.length <= 0"
                :options="customDomainOptions"
                name="custom_domain"
                :label="t('editor.form_settings.seo.form_domain')"
                :placeholder="t('editor.form_settings.seo.form_domain_placeholder')"
                wrapper-class="mb-0"
              >
                <template #label>
                  <span class="inline-flex flex-wrap items-center gap-1.5 text-sm">
                    {{ t('editor.form_settings.seo.form_domain') }}
                    <ProTag scenario="custom_domain" :allowed="canUseCustomDomain" :interactive="false" />
                  </span>
                </template>
              </SelectInput>
            </PlanFeatureGate>

            <UButton
              v-if="hasCustomDomains && workspace?.is_admin && planWorkspace === workspace"
              class="mt-2"
              size="xs"
              variant="link"
              color="neutral"
              icon="i-heroicons-arrow-top-right-on-square"
              :label="t('workspaces.settings.domains.title')"
              @click="useAppModals().openWorkspaceSettings('domains')"
            />

            <TextInput
              v-if="canEditSlug"
              :form="form"
              name="slug"
              dir="ltr"
              class="mt-4 max-w-xs"
              :label="t('editor.form_settings.seo.custom_url')"
              :help="t('editor.form_settings.seo.custom_url_help')"
              wrapper-class="mb-0"
            />

            <div
              class="mt-4 flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between t-fast"
              :class="form.can_be_indexed
                ? 'border-emerald-200 bg-emerald-50/60'
                : 'border-ink-200/80 bg-ink-50/60'"
              data-seo-field="can_be_indexed"
            >
              <div class="flex min-w-0 items-start gap-2.5">
                <UIcon
                  :name="form.can_be_indexed ? 'i-heroicons-magnifying-glass-circle' : 'i-heroicons-eye-slash'"
                  class="mt-0.5 h-5 w-5 shrink-0"
                  :class="form.can_be_indexed ? 'text-emerald-600' : 'text-ink-400'"
                />
                <div class="min-w-0">
                  <p class="text-sm font-medium text-ink-900">
                    {{ t('editor.form_settings.seo.indexable') }}
                  </p>
                  <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                    {{ form.can_be_indexed
                      ? t('editor.form_settings.seo.indexable_on_help')
                      : t('editor.form_settings.seo.indexable_off_help') }}
                  </p>
                </div>
              </div>
              <ToggleSwitchInput
                name="can_be_indexed"
                :form="form"
                :label="t('editor.form_settings.seo.indexable')"
                class="shrink-0"
                wrapper-class="mb-0"
              >
                <template #label>
                  <span class="sr-only">{{ t('editor.form_settings.seo.indexable') }}</span>
                </template>
              </ToggleSwitchInput>
            </div>
          </SettingsSection>
        </div>

        <!-- ------------------------- Live preview ------------------------- -->
        <aside class="order-1 lg:sticky lg:top-0 lg:order-2 lg:w-[19rem] lg:shrink-0">
          <SeoPreview
            :form="form"
            @image-measured="onImageMeasured"
          />
        </aside>
      </div>
    </div>
  </VForm>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useClipboard } from '@vueuse/core'
import ProTag from '~/components/app/ProTag.vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace, workspaceCanUsePlanLimit } from '~/lib/plan/feature-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import SeoPreview from '~/components/open/forms/components/SeoPreview.vue'
import SeoCharacterMeter from '~/components/open/forms/components/SeoCharacterMeter.vue'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import {
  SEO_TITLE,
  SEO_DESCRIPTION,
  measureField,
  buildSeoChecklist,
  computeSeoScore,
  resolveFormSeo,
  suggestSeoFromForm,
} from '~/lib/seo/form-seo.js'

const RING_CIRCUMFERENCE = 2 * Math.PI * 15.5

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))

const {
  isAllowed: canUseSeo,
  minimumPlanLabel: seoPlanLabel,
  requestUpgrade: requestSeoUpgrade,
} = usePlanFeatureGate('seo_meta', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.seo.upgrade_title'),
  modalDescription: () => t('editor.form_settings.seo.upgrade_desc', { plan: seoPlanLabel.value }),
})

const hasCustomDomains = useFeatureFlagRef('custom_domains', false)
const canEditSlug = useFeatureFlagRef('self_hosted', false)
const canUseCustomDomain = computed(() => (
  !useFeatureFlag('billing.enabled')
  || workspaceCanUsePlanLimit(planWorkspace.value, 'custom_domains')
))

const customDomainOptions = computed(() => (planWorkspace.value?.custom_domains || []).map(domain => ({
  name: domain,
  value: domain,
})))

// `seo_meta` arrives as `[]` from PHP when empty and can be missing entirely on
// forms created before the column existed. Everything below binds straight into
// it, so normalise on mount *and* whenever the edited form is swapped out.
const normalizeSeoMeta = (currentForm) => {
  if (!currentForm) return

  const existing = (currentForm.seo_meta && typeof currentForm.seo_meta === 'object' && !Array.isArray(currentForm.seo_meta))
    ? currentForm.seo_meta
    : {}

  currentForm.seo_meta = {
    ...existing,
    page_title: existing.page_title ?? null,
    page_description: existing.page_description ?? null,
    page_thumbnail: existing.page_thumbnail ?? null,
    page_favicon: existing.page_favicon ?? null,
  }

  // A domain removed from the workspace after the form was saved would keep
  // rendering a dead option, and saving it back re-validates against a list it
  // is no longer on.
  const domains = planWorkspace.value?.custom_domains
  if (currentForm.custom_domain && Array.isArray(domains) && !domains.includes(currentForm.custom_domain)) {
    currentForm.custom_domain = null
  }
}

watch(form, normalizeSeoMeta, { immediate: true })

const seoMeta = computed(() => form.value?.seo_meta || {})
const seoSettings = reactive(Object.fromEntries(
  ['page_title', 'page_description', 'page_thumbnail', 'page_favicon'].map(key => [
    key,
    computed({
      get: () => seoMeta.value[key],
      set: (value) => {
        if (!canUseSeo.value) {
          requestSeoUpgrade()
          return
        }
        form.value.seo_meta[key] = value
      },
    }),
  ]),
))
const domainSettings = reactive({
  custom_domain: computed({
    get: () => form.value.custom_domain,
    set: (value) => {
      if (value && !canUseCustomDomain.value) {
        openPlanLimitUpgrade({ type: 'plan_limit', code: 'custom_domain' })
        return
      }
      form.value.custom_domain = value
    },
  }),
})

const seoContext = computed(() => ({
  appUrl: runtimeConfig.public.appUrl || 'https://formy.co.il',
  appName: runtimeConfig.public.appName || 'Formy',
}))

const resolved = computed(() => resolveFormSeo(form.value, seoContext.value))
const shareUrl = computed(() => resolved.value.shareUrl)

const titleMeter = computed(() => measureField(seoMeta.value.page_title, SEO_TITLE))
const descriptionMeter = computed(() => measureField(seoMeta.value.page_description, SEO_DESCRIPTION))

// The empty state has to name the real consequence: with a form description we
// fall back to it; without one a branded form's card carries the short Formy
// credit, and a white-label form's card ships with no description line.
const descriptionEmptyLabel = computed(() => {
  if (resolved.value.descriptionSource === 'form') return t('editor.form_settings.seo.meter.description.empty')
  if (resolved.value.descriptionSource === 'branding') {
    return t('editor.form_settings.seo.meter.description.empty_branding_credit', { credit: resolved.value.description })
  }
  return t('editor.form_settings.seo.meter.description.empty_no_fallback')
})

// Reported by the preview's image probe, so the ratio warning is based on the
// file the networks will actually crop rather than on what was uploaded where.
const imageDimensions = ref(null)
const onImageMeasured = (dimensions) => {
  imageDimensions.value = dimensions
}

const checklist = computed(() => buildSeoChecklist(form.value, {
  ...seoContext.value,
  resolved: resolved.value,
  imageDimensions: seoMeta.value.page_thumbnail ? imageDimensions.value : null,
}))

const score = computed(() => computeSeoScore(checklist.value))

const ringOffset = computed(() => RING_CIRCUMFERENCE * (1 - score.value.score / 100))
const ringColorClass = computed(() => {
  if (score.value.score >= 90) return 'text-emerald-500'
  if (score.value.score >= 50) return 'text-amber-500'
  return 'text-ink-300'
})
const ringTextClass = computed(() => {
  if (score.value.score >= 90) return 'text-emerald-600'
  if (score.value.score >= 50) return 'text-amber-600'
  return 'text-ink-500'
})

const chipClass = (status) => ({
  done: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-700',
  todo: 'border-ink-200 bg-white text-ink-500',
}[status])

const chipIcon = (status) => ({
  done: 'i-heroicons-check-circle',
  warn: 'i-heroicons-exclamation-triangle',
  todo: 'i-heroicons-plus-circle',
}[status])

const suggestion = computed(() => suggestSeoFromForm(form.value, seoContext.value))
const hasSuggestion = computed(() => Object.keys(suggestion.value).length > 0)

const applySuggestion = () => {
  if (!canUseSeo.value) {
    requestSeoUpgrade()
    return
  }
  if (!form.value?.seo_meta) return
  Object.entries(suggestion.value).forEach(([key, value]) => {
    if (!value) return
    form.value.seo_meta[key] = value
  })
}

const imageWarning = computed(() => {
  if (!seoMeta.value.page_thumbnail) return null
  const grade = checklist.value.find(item => item.id === 'thumbnail')?.meta
  if (!grade || grade.status === 'ok') return null
  if (grade.status === 'ratio') {
    return t('editor.form_settings.seo.image_ratio_warning', {
      width: grade.width,
      height: grade.height,
    })
  }
  return t('editor.form_settings.seo.image_small_warning', {
    width: grade.width,
    height: grade.height,
  })
})

const { copy, copied } = useClipboard({ copiedDuring: 2000 })
const alert = useAlert()
const copyShareUrl = () => {
  if (!shareUrl.value) return
  copy(shareUrl.value)
  alert.success(t('editor.form_settings.seo.link_copied'))
}

// Checklist chips are shortcuts, not decoration: clicking one has to land the
// user on the control that clears it.
const focusField = (field) => {
  if (import.meta.server || !field) return
  if (field !== 'can_be_indexed' && !canUseSeo.value) {
    requestSeoUpgrade()
    return
  }
  const el = document.getElementById(field) || document.querySelector(`[data-seo-field="${field}"]`)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  if (typeof el.focus === 'function') el.focus({ preventScroll: true })
}
</script>
