<template>
  <div
    class="space-y-5"
    data-testid="workspace-brand-settings"
  >
    <div>
      <!-- Focus lands here after a save or a discard, when the bar that held
           the button is gone. -->
      <h3
        ref="heading"
        tabindex="-1"
        class="flex flex-wrap items-center gap-2 text-lg font-medium text-neutral-900 outline-none"
      >
        {{ t('brand.workspace.title') }}
        <ProTag
          v-if="!canBrand"
          feature="remove_branding"
          scenario="remove_branding"
          :allowed="false"
          :upgrade-modal-title="t('brand.letterhead.upgrade_title')"
          :upgrade-modal-description="t('brand.letterhead.upgrade_description')"
        />
      </h3>
      <p class="mt-1 max-w-prose text-sm text-neutral-500">
        {{ t('brand.workspace.intro') }}
      </p>
      <p
        class="sr-only"
        role="status"
        aria-live="polite"
        data-testid="workspace-brand-status"
      >
        {{ statusMessage }}
      </p>
    </div>

    <div
      v-if="!workspace"
      class="space-y-3"
      aria-hidden="true"
    >
      <USkeleton class="h-20 w-full rounded-xl" />
      <USkeleton class="h-36 w-full rounded-xl" />
    </div>

    <template v-else>
      <!-- Saved while the plan included it, and kept after a downgrade. -->
      <UAlert
        v-if="isAdmin && !canBrand && hasStoredBrand"
        color="warning"
        variant="subtle"
        icon="i-heroicons-pause-circle"
        :title="t('brand.workspace.dormant_title')"
        :description="t('brand.workspace.dormant')"
        :actions="[
          { label: t('brand.workspace.locked_cta'), color: 'warning', variant: 'solid', onClick: requestUpgrade },
          { label: t('brand.workspace.clear'), color: 'neutral', variant: 'ghost', onClick: confirmClear },
        ]"
        data-testid="workspace-brand-dormant"
      />
      <UAlert
        v-else-if="isAdmin && !canBrand"
        color="warning"
        variant="subtle"
        icon="i-heroicons-swatch"
        :title="t('brand.workspace.locked_title')"
        :description="t('brand.workspace.locked_body')"
        :actions="[{ label: t('brand.workspace.locked_cta'), color: 'warning', variant: 'solid', onClick: requestUpgrade }]"
        data-testid="workspace-brand-locked"
      />
      <UAlert
        v-if="!isAdmin"
        color="neutral"
        variant="subtle"
        icon="i-heroicons-eye"
        :description="t('brand.workspace.read_only')"
        data-testid="workspace-brand-read-only"
      />

      <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-7">
        <div class="min-w-0">
          <PlanFeatureGate
            v-if="isAdmin"
            feature="remove_branding"
            scenario="remove_branding"
            :allowed="canBrand"
            :label="t('brand.workspace.title')"
            :upgrade-modal-title="t('brand.letterhead.upgrade_title')"
            :upgrade-modal-description="t('brand.letterhead.upgrade_description')"
          >
            <div class="divide-y divide-ink-100">
              <!-- Logo -->
              <section
                class="space-y-2.5 pb-6"
                :aria-labelledby="`${uid}-logo`"
              >
                <div>
                  <h4
                    :id="`${uid}-logo`"
                    class="text-sm font-semibold text-ink-900"
                  >
                    {{ t('brand.workspace.logo') }}
                  </h4>
                  <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                    {{ t('brand.workspace.logo_help') }}
                  </p>
                </div>
                <div
                  v-if="draft.logo_picture && logoState === 'idle'"
                  class="flex flex-wrap items-center gap-3 rounded-xl bg-ink-50/60 p-3 ring-1 ring-inset ring-ink-200/80"
                  data-testid="workspace-brand-logo"
                >
                  <span class="brand-logo-tile flex h-14 w-28 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ring-ink-200/80">
                    <img
                      :src="draft.logo_picture"
                      :alt="t('brand.workspace.logo')"
                      class="max-h-10 max-w-24 object-contain"
                    >
                  </span>
                  <span class="flex flex-wrap gap-1.5">
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="outline"
                      icon="i-heroicons-arrow-path"
                      :label="t('brand.workspace.logo_replace')"
                      @click="logoDrop?.open()"
                    />
                    <UButton
                      size="sm"
                      color="neutral"
                      variant="ghost"
                      icon="i-heroicons-trash"
                      :label="t('brand.workspace.logo_remove')"
                      data-testid="workspace-brand-logo-remove"
                      @click="removeLogo"
                    />
                  </span>
                </div>
                <BrandImageDrop
                  v-show="!draft.logo_picture || logoState !== 'idle'"
                  ref="logoDrop"
                  compact
                  icon="i-lucide-image-up"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                  :title="t('brand.workspace.logo_upload')"
                  :hint="t('brand.workspace.logo_hint')"
                  :state="logoState"
                  :busy-label="t('brand.workspace.logo_preparing')"
                  :error="logoError"
                  @file="onLogoFile"
                />
              </section>

              <!-- Accent colour -->
              <section
                class="space-y-2.5 py-6"
                :aria-labelledby="`${uid}-color`"
              >
                <div>
                  <h4
                    :id="`${uid}-color`"
                    class="text-sm font-semibold text-ink-900"
                  >
                    {{ t('brand.workspace.color') }}
                  </h4>
                  <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                    {{ t('brand.workspace.color_help') }}
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                  <span class="relative inline-flex">
                    <input
                      :id="`${uid}-color-input`"
                      type="color"
                      class="h-11 w-14 cursor-pointer rounded-lg border border-ink-300 bg-white p-1 outline-none transition-transform duration-150 ease-out focus-visible:ring-2 focus-visible:ring-brand-300 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
                      :class="{ 'opacity-40': !draft.color }"
                      :value="draft.color || DEFAULT_FORM_COLOR"
                      :aria-label="t('brand.workspace.color')"
                      data-testid="workspace-brand-color"
                      @input="draft.color = $event.target.value"
                    >
                    <!-- Not set: struck through, so the default swatch is not read as a choice. -->
                    <span
                      v-if="!draft.color"
                      class="pointer-events-none absolute inset-1 overflow-hidden rounded-md"
                      aria-hidden="true"
                    >
                      <span class="absolute inset-x-[-20%] top-1/2 h-0.5 -rotate-[32deg] bg-ink-500" />
                    </span>
                  </span>
                  <!-- The brand book gives a code, so the code can be typed. -->
                  <input
                    ref="hexInput"
                    type="text"
                    class="h-11 w-28 rounded-lg border bg-white px-3 text-sm tabular-nums text-ink-800 outline-none transition-colors duration-150 placeholder:text-ink-400 focus-visible:ring-2 focus-visible:ring-brand-300 motion-reduce:transition-none"
                    :class="hexInvalid ? 'border-red-500' : 'border-ink-300'"
                    :value="hexText"
                    :dir="hexText ? 'ltr' : undefined"
                    :placeholder="t('brand.workspace.color_unset')"
                    :aria-label="t('brand.workspace.color_hex')"
                    :aria-invalid="hexInvalid ? 'true' : undefined"
                    :aria-describedby="hexInvalid ? `${uid}-color-hex-hint` : undefined"
                    maxlength="7"
                    spellcheck="false"
                    autocomplete="off"
                    data-testid="workspace-brand-color-hex"
                    @input="onHexInput($event.target.value)"
                    @blur="settleHex"
                    @keydown.enter.prevent="settleHex"
                  >
                  <UButton
                    v-if="draft.color"
                    size="sm"
                    color="neutral"
                    variant="ghost"
                    icon="i-heroicons-x-mark"
                    :label="t('brand.workspace.color_clear')"
                    data-testid="workspace-brand-color-clear"
                    @click="draft.color = null"
                  />
                </div>
                <p
                  v-if="hexInvalid"
                  :id="`${uid}-color-hex-hint`"
                  class="text-xs leading-relaxed text-red-600"
                  data-testid="workspace-brand-color-hex-hint"
                >
                  {{ t('brand.workspace.color_hex_hint') }}
                </p>
              </section>

              <!-- Font -->
              <section
                class="py-6"
                :aria-labelledby="`${uid}-font`"
              >
                <OptionSelectorInput
                  v-model="fontChoice"
                  name="workspace_brand_font"
                  :label="t('brand.workspace.font')"
                  :options="fontOptions"
                  :multiple="false"
                  :columns="3"
                  :help="fontChoice === DEFAULT_FONT_CHOICE ? t('brand.workspace.font_default_hint') : t('editor.form_settings.customization.font_help')"
                  data-testid="workspace-brand-font"
                >
                  <template #label>
                    <h4
                      :id="`${uid}-font`"
                      class="mb-1 text-sm font-semibold text-ink-900"
                    >
                      {{ t('brand.workspace.font') }}
                    </h4>
                  </template>
                  <template #icon="{ option }">
                    <span
                      class="flex h-7 items-center justify-center text-xl font-medium leading-none text-current"
                      :style="{ fontFamily: option.sampleFamily }"
                      aria-hidden="true"
                    >{{ option.sample }}</span>
                  </template>
                </OptionSelectorInput>
              </section>

              <!-- Page background -->
              <section
                class="py-6"
                :aria-labelledby="`${uid}-background`"
              >
                <PageBackgroundEditor
                  v-model="draft.page_background"
                  name="workspace_brand_background"
                  :label="t('brand.workspace.background')"
                  :has-logo="Boolean(draft.logo_picture)"
                >
                  <template #label>
                    <div class="mb-2.5">
                      <h4
                        :id="`${uid}-background`"
                        class="text-sm font-semibold text-ink-900"
                      >
                        {{ t('brand.workspace.background') }}
                      </h4>
                      <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                        {{ t('brand.workspace.background_help') }}
                      </p>
                    </div>
                  </template>
                </PageBackgroundEditor>
              </section>

              <!-- Letterhead -->
              <section
                class="pt-6"
                :aria-labelledby="`${uid}-letterhead`"
              >
                <LetterheadEditor
                  v-model="draft.letterhead"
                  name="workspace_brand_letterhead"
                  :label="t('brand.workspace.letterhead')"
                  :logo="draft.logo_picture || ''"
                  :logo-missing-help="t('brand.letterhead.logo_missing_workspace')"
                  :default-name="organizationNameOf(workspace)"
                  :rtl="isRtl"
                >
                  <template #label>
                    <div class="mb-2.5">
                      <h4
                        :id="`${uid}-letterhead`"
                        class="text-sm font-semibold text-ink-900"
                      >
                        {{ t('brand.workspace.letterhead') }}
                      </h4>
                      <p class="mt-0.5 text-xs leading-relaxed text-ink-500">
                        {{ t('brand.letterhead.intro') }}
                      </p>
                    </div>
                  </template>
                </LetterheadEditor>
              </section>
            </div>
          </PlanFeatureGate>

          <!-- Members see what the forms wear, without the controls. -->
          <dl
            v-else
            class="divide-y divide-ink-100 rounded-xl ring-1 ring-inset ring-ink-200/80"
            data-testid="workspace-brand-summary"
          >
            <div
              v-for="row in summaryRows"
              :key="row.key"
              class="flex min-h-14 items-center justify-between gap-4 px-4 py-3"
            >
              <dt class="text-sm text-ink-600">
                {{ row.label }}
              </dt>
              <dd class="flex min-w-0 items-center gap-2 text-sm font-medium text-ink-900">
                <img
                  v-if="row.image"
                  :src="row.image"
                  :alt="row.label"
                  class="max-h-8 max-w-24 object-contain"
                >
                <span
                  v-if="row.swatch"
                  class="size-5 shrink-0 rounded-md ring-1 ring-inset ring-black/10"
                  :style="row.swatch"
                  aria-hidden="true"
                />
                <span
                  v-if="row.text"
                  class="truncate"
                  :class="{ 'text-ink-500 font-normal': row.unset }"
                  :style="row.textStyle"
                  :dir="row.ltr ? 'ltr' : undefined"
                >{{ row.text }}</span>
              </dd>
            </div>
          </dl>
        </div>

        <!-- One preview at a time, so the panel stays in view beside the
             controls on a laptop screen. It turns to whatever is being
             edited: the letterhead to the PDF, the background to the page. -->
        <aside
          ref="previewAside"
          tabindex="-1"
          class="min-w-0 scroll-mt-4 space-y-3 outline-none lg:sticky lg:top-0 lg:self-start"
          :aria-labelledby="`${uid}-preview`"
          data-testid="workspace-brand-preview"
        >
          <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <h4
              :id="`${uid}-preview`"
              class="text-sm font-semibold text-ink-900"
            >
              {{ t('brand.workspace.preview_title') }}
            </h4>
            <SegmentedControl
              v-model="previewView"
              size="xs"
              :options="previewViews"
              :aria-label="t('brand.workspace.preview_switch')"
              data-testid="workspace-brand-preview-switch"
            />
          </div>
          <BrandWebPreview
            v-show="previewView === 'form'"
            :form="previewForm"
            :caption="false"
          />
          <LetterheadPreview
            v-show="previewView === 'pdf'"
            :form="previewForm"
            :caption="false"
            can-open-large
            :note="draftBrand?.letterhead ? t('brand.letterhead.preview_one_page') : ''"
            @open-large="openLargePreview"
          />
          <p class="text-xs leading-relaxed text-ink-500">
            {{ draftBrand ? t('brand.workspace.preview_note') : t('brand.workspace.empty') }}
          </p>
        </aside>

        <!-- The whole brand goes at once, so it sits apart from both the
             controls and "save": under the controls on a wide screen, after
             the previews on a phone. -->
        <div
          v-if="isAdmin && hasStoredBrand && canBrand"
          class="border-t border-ink-100 pt-4 lg:col-start-1"
        >
          <UButton
            size="sm"
            color="error"
            variant="ghost"
            icon="i-heroicons-trash"
            :label="t('brand.workspace.clear')"
            :disabled="saving"
            data-testid="workspace-brand-clear"
            @click="confirmClear"
          />
        </div>
      </div>

      <UModal
        v-model:open="largePreviewOpen"
        :title="t('brand.letterhead.preview_title')"
        :close="{ 'aria-label': t('common.close') }"
        :content="{ 'data-testid': 'workspace-brand-large-preview', onCloseAutoFocus: focusBack }"
        :ui="{ content: 'sm:max-w-3xl' }"
      >
        <template #body>
          <LetterheadPreview
            :form="previewForm"
            :caption="false"
            :note="draftBrand?.letterhead ? t('brand.letterhead.preview_one_page') : ''"
          />
        </template>
      </UModal>

      <!-- Leaving with work that is not saved: save it, keep it for later, or
           stay. Closing this dialog is "stay". -->
      <UModal
        v-model:open="leaveOpen"
        :title="t('brand.workspace.leave_title')"
        :description="t('brand.workspace.leave_body')"
        :close="{ 'aria-label': t('common.close') }"
        :content="{ onCloseAutoFocus: focusBack }"
        :ui="{ content: 'sm:max-w-md', footer: 'justify-end' }"
      >
        <template #footer>
          <div class="flex w-full flex-wrap justify-end gap-3">
            <UButton
              color="neutral"
              variant="outline"
              class="min-h-11 min-w-24 justify-center"
              :label="t('brand.workspace.leave_later')"
              :disabled="saving"
              data-testid="workspace-brand-leave-later"
              @click="settleLeave(true)"
            />
            <UButton
              color="primary"
              class="min-h-11 min-w-24 justify-center"
              :loading="saving"
              :label="saving ? t('brand.workspace.saving') : t('brand.workspace.save')"
              data-testid="workspace-brand-leave-save"
              @click="saveAndLeave"
            />
          </div>
        </template>
      </UModal>

      <Transition
        enter-active-class="transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-opacity"
        enter-from-class="translate-y-3 opacity-0 motion-reduce:translate-y-0"
        leave-active-class="transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.7,0,0.84,0)] motion-reduce:transition-opacity"
        leave-to-class="translate-y-3 opacity-0 motion-reduce:translate-y-0"
      >
        <div
          v-if="isAdmin && dirty"
          class="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl bg-white/95 px-4 py-3 shadow-lg ring-1 ring-ink-200/80 backdrop-blur-sm"
          role="region"
          :aria-label="t('brand.workspace.unsaved')"
          data-testid="workspace-brand-savebar"
        >
          <span class="min-w-0 flex-1 basis-56">
            <span class="flex items-center gap-2 text-sm font-medium text-ink-800">
              <span
                class="size-2 shrink-0 rounded-full bg-amber-500"
                aria-hidden="true"
              />
              {{ t('brand.workspace.unsaved') }}
            </span>
            <span class="mt-0.5 block ps-4 text-xs leading-relaxed text-ink-500">
              {{ t('brand.workspace.save_scope') }}
            </span>
          </span>
          <span class="flex flex-wrap gap-2">
            <!-- On a phone the previews sit under the whole editor. -->
            <UButton
              class="lg:hidden"
              color="neutral"
              variant="ghost"
              icon="i-heroicons-eye"
              square
              :aria-label="t('brand.workspace.preview_jump')"
              data-testid="workspace-brand-preview-jump"
              @click="showPreview"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :label="t('brand.workspace.discard')"
              :disabled="saving"
              data-testid="workspace-brand-discard"
              @click="discard"
            />
            <UButton
              color="primary"
              :loading="saving"
              :label="saving ? t('brand.workspace.saving') : t('brand.workspace.save')"
              data-testid="workspace-brand-save"
              @click="save"
            />
          </span>
        </div>
      </Transition>
    </template>
  </div>
</template>

<script>
/*
  Drafts outlive the tab: the settings modal unmounts a page when another tab
  opens, and a closed modal or a reload must not throw away a half-made brand.
  One draft per workspace, in memory and in the tab's session storage.
*/
const drafts = new Map()
</script>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import BrandImageDrop from '~/components/open/forms/components/design/BrandImageDrop.vue'
import BrandWebPreview from '~/components/open/forms/components/design/BrandWebPreview.vue'
import LetterheadEditor from '~/components/open/forms/components/design/LetterheadEditor.vue'
import LetterheadPreview from '~/components/open/forms/components/design/LetterheadPreview.vue'
import PageBackgroundEditor from '~/components/open/forms/components/design/PageBackgroundEditor.vue'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { readStorageItem, removeStorageItem, writeStorageItem } from '~/lib/browser/safe-storage.js'
import { prepareLogo, uploadBrandAsset } from '~/lib/forms/brand-images.js'
import { brandSampleForm } from '~/lib/forms/brand-sample-form.js'
import { FORM_FONTS, curatedFontStack, curatedFormFont } from '~/lib/forms/form-typography.js'
import { normalizeHex, pageBackgroundLayerStyle } from '~/lib/forms/page-background.js'
import { prefersReducedMotion } from '~/lib/motion/spring.js'
import {
  DEFAULT_FORM_COLOR,
  applyWorkspaceBrand,
  normalizeWorkspaceBrand,
  organizationNameOf,
} from '~/lib/forms/workspace-brand.js'

const { t } = useI18n()
const alert = useAlert()
const uid = useId()
const { isRtl } = useAppDirection()
const { current: workspace } = useCurrentWorkspace()
const { saveBrand } = useWorkspaces()

const { isAllowed: canBrand, requestUpgrade } = usePlanFeatureGate('remove_branding', {
  modalTitle: () => t('brand.letterhead.upgrade_title'),
  modalDescription: () => t('brand.letterhead.upgrade_description'),
})

const isAdmin = computed(() => Boolean(workspace.value?.is_admin))
const storedBrand = computed(() => normalizeWorkspaceBrand(workspace.value?.settings?.brand))
const hasStoredBrand = computed(() => storedBrand.value !== null)

// ---------------------------------------------------------------------------
// The draft
// ---------------------------------------------------------------------------

const EMPTY = Object.freeze({ logo_picture: null, color: null, font_family: null, page_background: null, letterhead: null })
const storageKey = id => `formy:brand-draft:${id}`
const fromBrand = brand => JSON.parse(JSON.stringify({ ...EMPTY, ...(brand || {}) }))

function restoreDraft(id) {
  if (drafts.has(id)) return drafts.get(id)
  let saved = null
  try {
    saved = JSON.parse(readStorageItem('session', storageKey(id)) || 'null')
  } catch {
    saved = null
  }
  const draft = reactive(saved && typeof saved === 'object' ? { ...EMPTY, ...saved } : fromBrand(storedBrand.value))
  drafts.set(id, draft)
  return draft
}

const draft = computed(() => (workspace.value ? restoreDraft(workspace.value.id) : reactive({ ...EMPTY })))
const draftBrand = computed(() => normalizeWorkspaceBrand(draft.value))
const dirty = computed(() => JSON.stringify(draftBrand.value) !== JSON.stringify(storedBrand.value))

watch(() => JSON.stringify(draft.value), (json) => {
  const id = workspace.value?.id
  if (!id) return
  if (dirty.value) writeStorageItem('session', storageKey(id), json)
  else removeStorageItem('session', storageKey(id))
})

// The preview turns to what an edit changes. A reset (discard, save, someone
// else's save) is not an edit, so it leaves the preview where it is.
let followEdits = true

function resetDraft() {
  const id = workspace.value?.id
  if (!id) return
  followEdits = false
  Object.assign(restoreDraft(id), fromBrand(storedBrand.value))
  removeStorageItem('session', storageKey(id))
  nextTick(() => {
    followEdits = true
  })
}

// Someone else saved while this tab sat untouched: show their brand.
watch(storedBrand, () => {
  if (!dirty.value) resetDraft()
})

// What a screen reader hears when the save bar comes and goes. A save is
// announced by its toast, so it only clears this.
const statusMessage = ref('')
watch(dirty, (isDirty) => {
  if (!isAdmin.value) return
  statusMessage.value = isDirty ? t('brand.workspace.unsaved') : ''
})

// The save bar that held the focused button is gone after a save or a
// discard; the page's heading takes the focus rather than the document.
const heading = ref(null)
const focusHeading = () => nextTick(() => heading.value?.focus({ preventScroll: true }))

const discard = () => {
  resetDraft()
  nextTick(() => {
    statusMessage.value = t('brand.workspace.discarded')
  })
  focusHeading()
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

const saving = ref(false)

const payloadOf = brand => ({ ...EMPTY, ...(brand || {}) })

function errorMessage(error, fallback) {
  const validation = error?.data?.errors && typeof error?.data?.message === 'string'
  return validation ? error.data.message : fallback
}

// Resolves whether the brand was saved: leaving the page waits on it.
const save = () => {
  if (saving.value || !workspace.value) return Promise.resolve(false)
  const brand = draftBrand.value
  if (brand && !canBrand.value) {
    requestUpgrade()
    return Promise.resolve(false)
  }
  saving.value = true
  return saveBrand(workspace.value.id, payloadOf(brand))
    .then(() => {
      resetDraft()
      alert.success(t(brand ? 'brand.workspace.saved' : 'brand.workspace.cleared'))
      focusHeading()
      return true
    })
    .catch((error) => {
      if (!handlePlanLimitError(error)) alert.error(errorMessage(error, t('brand.workspace.save_failed')))
      return false
    })
    .finally(() => {
      saving.value = false
    })
}

const confirmClear = () => {
  alert.confirm(
    t('brand.workspace.clear_confirm'),
    () => {
      if (!workspace.value) return
      saving.value = true
      saveBrand(workspace.value.id, payloadOf(null))
        .then(() => {
          resetDraft()
          alert.success(t('brand.workspace.cleared'))
          focusHeading()
        })
        .catch(error => alert.error(errorMessage(error, t('brand.workspace.save_failed'))))
        .finally(() => {
          saving.value = false
        })
    },
    null,
    false,
    {
      title: t('brand.workspace.clear_title'),
      successLabel: t('brand.workspace.clear'),
      failureLabel: t('common.cancel'),
      color: 'error',
    },
  )
}

// ---------------------------------------------------------------------------
// Leaving with unsaved work
// ---------------------------------------------------------------------------

// Both dialogs on this page open without a trigger of their own, so when they
// close Reka would leave focus on the page itself. Hand it back to where it
// was, unless that is gone (the settings closed with them).
let focusBeforeDialog = null
const rememberFocus = () => {
  focusBeforeDialog = globalThis.document?.activeElement || null
}
const focusBack = (event) => {
  const target = focusBeforeDialog
  focusBeforeDialog = null
  if (!target?.isConnected || typeof target.focus !== 'function') return
  event.preventDefault()
  target.focus({ preventScroll: true })
}

// The settings dialog asks before it lets go of this page while the draft
// differs from what forms show. The draft would survive (it is kept per tab),
// but the forms would not show it, and that is easy to miss.
const holdSettings = inject('workspaceSettingsLeaveGuard', null)
const leaveOpen = ref(false)
let leaveResolve = null

const settleLeave = (allowed) => {
  const resolve = leaveResolve
  leaveResolve = null
  leaveOpen.value = false
  resolve?.(allowed)
}

const leaveGuard = () => {
  if (!isAdmin.value || !dirty.value) return true
  if (leaveResolve) return false
  return new Promise((resolve) => {
    leaveResolve = resolve
    rememberFocus()
    leaveOpen.value = true
  })
}

// Closed any other way (X, Escape, outside): stay.
watch(leaveOpen, (open) => {
  if (!open && leaveResolve) settleLeave(false)
})

const saveAndLeave = () => {
  save().then((saved) => {
    if (leaveResolve) settleLeave(saved)
  })
}

watch(() => isAdmin.value && dirty.value, (holding) => {
  holdSettings?.('brand', holding ? leaveGuard : null)
}, { immediate: true })

onBeforeUnmount(() => {
  holdSettings?.('brand', null)
  if (leaveResolve) settleLeave(true)
})

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------

const logoDrop = ref(null)
const logoState = ref('idle')
const logoError = ref('')
let logoToken = 0

// The removed logo's buttons go with it; the upload area that replaces them
// takes the focus.
const removeLogo = () => {
  draft.value.logo_picture = null
  nextTick(() => logoDrop.value?.focus?.())
}

const onLogoFile = (file) => {
  const token = ++logoToken
  logoState.value = 'busy'
  logoError.value = ''
  prepareLogo(file)
    .then(blob => uploadBrandAsset(blob, 'logo'))
    .then((url) => {
      if (token !== logoToken) return
      draft.value.logo_picture = url
      logoState.value = 'idle'
    })
    .catch((error) => {
      if (token !== logoToken) return
      logoState.value = 'error'
      logoError.value = t(`brand.upload_errors.${error?.code || 'upload_failed'}`)
    })
}

onBeforeUnmount(() => {
  logoToken += 1
})

// ---------------------------------------------------------------------------
// Colour code
// ---------------------------------------------------------------------------

// Typed as the brand book gives it, with or without "#". A full code applies
// as it is typed; a short one ("#1E3") on leaving the field. A code that is
// not one stays in the field with a hint, and the colour keeps its last value.
const hexInput = ref(null)
const hexText = ref('')
const hexTouched = ref(false)
const withHash = text => (text.startsWith('#') ? text : `#${text}`)
const hexInvalid = computed(() => hexTouched.value && hexText.value.trim() !== '' && !normalizeHex(withHash(hexText.value.trim())))

watch(() => draft.value.color, (color) => {
  if (globalThis.document?.activeElement === hexInput.value && hexInput.value) return
  hexText.value = color ? color.toUpperCase() : ''
  hexTouched.value = false
}, { immediate: true })

const onHexInput = (value) => {
  hexText.value = value
  const text = value.trim()
  if (/^#?[0-9a-f]{6}$/i.test(text)) draft.value.color = withHash(text).toLowerCase()
}

const settleHex = () => {
  const text = hexText.value.trim()
  if (text === '') {
    draft.value.color = null
    hexTouched.value = false
    return
  }
  const color = normalizeHex(withHash(text))
  hexTouched.value = true
  if (!color) return
  draft.value.color = color
  hexText.value = color.toUpperCase()
}

// ---------------------------------------------------------------------------
// Font
// ---------------------------------------------------------------------------

const DEFAULT_FONT_CHOICE = 'default'

const fontChoice = computed({
  get: () => curatedFormFont(draft.value.font_family)?.value ?? DEFAULT_FONT_CHOICE,
  set: (value) => {
    draft.value.font_family = value === DEFAULT_FONT_CHOICE ? null : value
  },
})

const fontOptions = computed(() => FORM_FONTS.map(font => ({
  name: font.value ?? DEFAULT_FONT_CHOICE,
  label: t(`editor.form_settings.customization.font_${font.key}`),
  tooltip: t(`editor.form_settings.customization.font_${font.key}_hint`),
  sample: 'שלום',
  sampleFamily: curatedFontStack(font),
})))

// ---------------------------------------------------------------------------
// Preview and summary
// ---------------------------------------------------------------------------

const previewForm = computed(() => applyWorkspaceBrand(
  brandSampleForm(t, { rtl: isRtl.value }),
  draftBrand.value,
  { letterheadAllowed: true },
))

const largePreviewOpen = ref(false)
const openLargePreview = () => {
  rememberFocus()
  largePreviewOpen.value = true
}

const previewView = ref('form')
const previewViews = computed(() => [
  { value: 'form', label: t('brand.workspace.preview_web') },
  { value: 'pdf', label: t('brand.workspace.preview_pdf') },
])

// The preview turns to what an edit changes (see `followEdits`).
const followEdit = view => (now, before) => {
  if (followEdits && now !== before) previewView.value = view
}
watch(() => JSON.stringify(draft.value.letterhead ?? null), followEdit('pdf'))
watch(() => JSON.stringify(draft.value.page_background ?? null), followEdit('form'))

// The save bar's way to the previews on a phone, where they sit under the
// whole editor. The jump is instant when motion is reduced.
const previewAside = ref(null)
const showPreview = () => {
  const aside = previewAside.value
  if (!aside) return
  aside.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  aside.focus({ preventScroll: true })
}

const summaryRows = computed(() => {
  const brand = storedBrand.value || {}
  const none = t('brand.workspace.summary_none')
  const font = brand.font_family ? curatedFormFont(brand.font_family) : null
  const background = brand.page_background
  const letterhead = brand.letterhead
  return [
    {
      key: 'logo',
      label: t('brand.workspace.logo'),
      image: brand.logo_picture || null,
      text: brand.logo_picture ? '' : none,
      unset: !brand.logo_picture,
    },
    {
      key: 'color',
      label: t('brand.workspace.color'),
      swatch: brand.color ? { backgroundColor: brand.color } : null,
      text: brand.color ? brand.color.toUpperCase() : none,
      ltr: Boolean(brand.color),
      unset: !brand.color,
    },
    {
      key: 'font',
      label: t('brand.workspace.font'),
      text: font ? t(`editor.form_settings.customization.font_${font.key}`) : none,
      textStyle: font ? { fontFamily: curatedFontStack(font) } : null,
      unset: !font,
    },
    {
      key: 'background',
      label: t('brand.workspace.background'),
      swatch: background ? pageBackgroundLayerStyle(background) : null,
      text: background ? t(`brand.background.type_${background.type}`) : none,
      unset: !background,
    },
    {
      key: 'letterhead',
      label: t('brand.workspace.letterhead'),
      text: letterhead ? t(`brand.letterhead.mode_${letterhead.mode}`) : none,
      unset: !letterhead,
    },
  ]
})
</script>

<style scoped>
/* A transparent logo shows its edges against a faint checkerboard. */
.brand-logo-tile {
  background-color: #fff;
  background-image:
    linear-gradient(45deg, rgb(0 0 0 / 0.04) 25%, transparent 25%),
    linear-gradient(-45deg, rgb(0 0 0 / 0.04) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, rgb(0 0 0 / 0.04) 75%),
    linear-gradient(-45deg, transparent 75%, rgb(0 0 0 / 0.04) 75%);
  background-position: 0 0, 0 6px, 6px -6px, -6px 0;
  background-size: 12px 12px;
}
</style>
