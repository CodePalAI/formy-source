<template>
  <div class="builder" :class="{ 'has-lead': $slots.lead }" data-testid="studio-template-quick" @keydown.capture="input = 'keyboard'" @pointerdown.capture="input = 'pointer'">
    <!-- The title leads the panel on a laptop and the whole screen on a phone, above the page -->
    <div v-if="$slots.lead" class="lead">
      <slot name="lead" />
    </div>

    <form class="panel" novalidate @submit.prevent="submit">

      <!-- Three starting styles, each shown as its own letterhead; pointing at one shows its page on the stage -->
      <section class="presets" aria-labelledby="studio-quick-presets-title">
        <h2 id="studio-quick-presets-title" class="panel-label">{{ t('studio.templates.builder.presets_title') }}</h2>
        <div class="preset-row" role="radiogroup" aria-labelledby="studio-quick-presets-title">
          <button
            v-for="name in PRESET_NAMES"
            :key="name"
            type="button"
            role="radio"
            class="preset"
            :class="{ 'is-previewing': previewing === name }"
            :aria-checked="current === name"
            :data-testid="`studio-template-quick-preset-${name}`"
            @click="choosePreset(name)"
            @pointerenter="hoverPreset(name)"
            @pointerleave="leavePreset"
            @focus="focusPreset(name)"
            @blur="leavePreset"
          >
            <span
              v-if="presetCrops[name]"
              class="preset-letterhead"
              :style="presetCrops[name]"
              role="img"
              :aria-label="t('studio.templates.builder.preset_letterhead', { name: t(`studio.templates.builder.presets.${name}`) })"
              :data-testid="`studio-template-quick-preset-${name}-real`"
            />
            <QuickPageThumb
              v-else
              crop
              deep
              :layout="PRESETS[name].header_layout"
              :accent="PRESETS[name].accent"
              :boxes="PRESETS[name].section_boxes"
              :numbering="PRESETS[name].numbering"
              :stamps="PRESETS[name].receipt_stamp"
              class="preset-thumb"
            />
            <span class="preset-name">
              <UIcon v-if="current === name" name="i-heroicons-check-circle-20-solid" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              {{ t(`studio.templates.builder.presets.${name}`) }}
            </span>
          </button>
        </div>
        <p class="preset-note" data-testid="studio-template-quick-preset-note">{{ current ? t('studio.templates.builder.preset_hint') : t('studio.templates.builder.preset_custom') }}</p>
      </section>

      <!-- Described in words: the fields fill, one line says what changed, and it can be undone -->
      <section v-if="describeAvailable" class="describe" data-testid="studio-template-quick-describe">
        <label for="studio-quick-describe" class="panel-label">{{ t('studio.templates.builder.describe.label') }}</label>
        <div class="describe-field">
          <UTextarea
            id="studio-quick-describe"
            v-model="describeText"
            :placeholder="t('studio.templates.builder.describe.placeholder')"
            :rows="narrow ? 3 : 2"
            autoresize
            :maxrows="5"
            :dir="fieldDir(describeText)"
            class="min-w-0 flex-1"
            :maxlength="600"
            :disabled="describing"
            data-testid="studio-template-quick-describe-input"
            @keydown.enter.exact.prevent="describe"
          />
          <UButton
            type="button"
            color="primary"
            variant="soft"
            square
            :icon="forwardIcon"
            trailing
            class="press shrink-0 self-end max-sm:min-h-11 max-sm:min-w-11"
            :loading="describing"
            :disabled="!describeText.trim()"
            :aria-label="t('studio.templates.builder.describe.submit')"
            :title="t('studio.templates.builder.describe.submit')"
            data-testid="studio-template-quick-describe-submit"
            @click="describe"
          />
        </div>
        <p v-if="describing" class="describe-note" role="status">{{ t('studio.templates.builder.describe.working') }}</p>
        <p v-else-if="describeActive" class="describe-note is-done" role="status" data-testid="studio-template-quick-describe-line">
          <span>{{ describeLine }}</span>
          <span aria-hidden="true">·</span>
          <button type="button" class="describe-undo" data-testid="studio-template-quick-describe-undo" @click="undoDescribe">{{ t('studio.templates.builder.describe.undo') }}</button>
        </p>
        <p v-else-if="describeError" class="describe-note is-error" role="alert" data-testid="studio-template-quick-describe-error">{{ describeError }}</p>
      </section>

      <div class="groups">
        <!-- 1. The letterhead -->
        <QuickGroup
          ref="headerGroup"
          name="header"
          :title="t('studio.templates.builder.groups.header')"
          :summary="summaries.header"
          :open="isOpen('header')"
          :lit="lit === 'header'"
          @update:open="setOpen('header', $event)"
          @light="light"
        >
          <!-- Taken from a file: one row on it; the built fields stay as they were, hidden -->
          <div v-if="fromFile.header" class="file-row" data-testid="studio-template-quick-header-file">
            <p class="file-name">
              <UIcon name="i-heroicons-document-text" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span dir="auto">{{ fromFileLabel('header') }}</span>
            </p>
            <div class="file-actions">
              <UButton color="neutral" variant="outline" size="sm" class="press" :label="t('studio.templates.builder.replace')" data-testid="studio-template-quick-header-replace" :disabled="keeping.header" @click="openImport('header')" />
              <UButton color="neutral" variant="ghost" size="sm" class="press" :label="t('studio.templates.builder.back_to_build')" data-testid="studio-template-quick-header-build" :disabled="keeping.header" @click="backToBuild('header')" />
            </div>
            <p v-if="removedLine('header')" class="removed-line" data-testid="studio-template-quick-header-removed">
              <span>{{ removedLine('header') }}</span>
              <button type="button" class="removed-keep" :disabled="keeping.header" data-testid="studio-template-quick-header-keep" @click="keepNumbers('header')">
                {{ keeping.header ? t('studio.templates.builder.removed.keeping') : t('studio.templates.builder.removed.keep') }}
              </button>
            </p>
            <p v-if="keptNote.header" class="removed-line" role="status" data-testid="studio-template-quick-header-kept">{{ keptNote.header }}</p>
            <p v-if="keepError.header" class="text-xs text-red-700" role="alert">{{ keepError.header }}</p>
          </div>

          <template v-else>
            <fieldset class="field">
              <legend class="sr-only">{{ t('studio.templates.builder.source.legend_header') }}</legend>
              <div class="segmented">
                <label v-for="source in SOURCES" :key="source" class="segment">
                  <input v-model="sourceIntent.header" type="radio" name="studio-quick-header-source" :value="source" class="sr-only" :data-testid="`studio-template-quick-header-source-${source}`" @change="chooseSource('header', source)">
                  <span>{{ t(`studio.templates.builder.source.${source}`) }}</span>
                </label>
              </div>
            </fieldset>

            <div class="field">
              <span class="field-label">{{ t('studio.templates.quick_logo') }}</span>
              <div class="flex items-center gap-3">
                <span class="logo-well">
                  <img v-if="logoUrl" :src="logoUrl" :alt="t('studio.templates.quick_logo')" class="h-full w-full object-contain p-1.5" data-testid="studio-template-quick-logo">
                  <UIcon v-else-if="logoUploading" name="i-heroicons-arrow-path" class="h-5 w-5 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
                  <UIcon v-else name="i-heroicons-photo" class="h-6 w-6 text-ink-300" aria-hidden="true" />
                </span>
                <div class="flex min-w-0 flex-col items-start gap-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <UButton
                      color="neutral"
                      variant="outline"
                      size="sm"
                      icon="i-heroicons-arrow-up-tray"
                      class="press"
                      :label="logoUrl ? t('studio.templates.quick_logo_replace') : t('studio.templates.quick_logo_choose')"
                      :loading="logoUploading"
                      data-testid="studio-template-quick-logo-choose"
                      @click="logoInput?.click()"
                    />
                    <UButton
                      v-if="logoUrl && !logoUploading"
                      color="neutral"
                      variant="ghost"
                      size="sm"
                      class="press"
                      :label="t('studio.templates.quick_logo_remove')"
                      data-testid="studio-template-quick-logo-remove"
                      @click="removeLogo"
                    />
                  </div>
                  <span class="text-xs text-ink-600" :role="logoUploading ? 'status' : undefined">
                    {{ logoUploading ? t('studio.templates.quick_logo_uploading') : t('studio.templates.quick_logo_hint') }}
                  </span>
                </div>
                <input ref="logoInput" type="file" :accept="LOGO_ACCEPT" class="sr-only" tabindex="-1" aria-hidden="true" data-testid="studio-template-quick-logo-input" @change="onLogo">
              </div>
              <p v-if="logoError" class="text-sm text-red-700" role="alert">{{ logoError }}</p>
            </div>

            <fieldset v-if="logoUrl" class="field">
              <legend class="field-label">{{ t('studio.templates.builder.logo_size') }}</legend>
              <div class="segmented">
                <label v-for="size in LOGO_SIZES" :key="size" class="segment">
                  <input v-model="fields.logo_size" type="radio" name="studio-quick-logo-size" :value="size" class="sr-only" :data-testid="`studio-template-quick-logo-size-${size}`">
                  <span>{{ t(`studio.templates.builder.sizes.${size}`) }}</span>
                </label>
              </div>
            </fieldset>

            <UFormField :label="t('studio.templates.quick_org')" name="org_name_he">
              <UInput v-model="fields.org_name_he" :placeholder="t('studio.templates.quick_org_placeholder')" :dir="fieldDir(fields.org_name_he)" class="w-full" :maxlength="120" data-testid="studio-template-quick-org" />
            </UFormField>

            <fieldset class="field">
              <legend class="field-label">{{ t('studio.templates.builder.layout') }}</legend>
              <div class="layout-row">
                <label v-for="layout in HEADER_LAYOUTS" :key="layout" class="layout">
                  <input v-model="fields.header_layout" type="radio" name="studio-quick-layout" :value="layout" class="sr-only" :data-testid="`studio-template-quick-layout-${layout}`">
                  <QuickPageThumb crop :layout="layout" :accent="fields.accent ?? undefined" :boxes="fields.section_boxes" :numbering="fields.numbering" :stamps="fields.receipt_stamp" class="layout-thumb" />
                  <span class="layout-name">{{ t(`studio.templates.builder.layouts.${layout}`) }}</span>
                </label>
              </div>
            </fieldset>

            <fieldset class="field">
              <legend class="field-label">{{ t('studio.templates.quick_lines') }}</legend>
              <div v-for="(line, index) in fields.lines" :key="index" class="flex items-center gap-1.5">
                <UInput
                  v-model="fields.lines[index]"
                  :placeholder="index === 0 ? t('studio.templates.quick_line_placeholder') : ''"
                  :aria-label="t('studio.templates.quick_line_label', { number: index + 1 })"
                  :dir="fieldDir(fields.lines[index])"
                  class="min-w-0 flex-1"
                  :maxlength="140"
                  :data-testid="`studio-template-quick-line-${index}`"
                />
                <!-- A lone empty line has nothing to remove -->
                <UButton
                  v-if="fields.lines.length > 1 || fields.lines[index]"
                  color="neutral"
                  variant="ghost"
                  size="sm"
                  icon="i-heroicons-x-mark"
                  class="press"
                  :aria-label="t('studio.templates.quick_line_remove', { number: index + 1 })"
                  @click="removeLine(index)"
                />
              </div>
              <UButton
                v-if="fields.lines.length < QUICK_LINES_MAX"
                color="neutral"
                variant="ghost"
                size="sm"
                icon="i-heroicons-plus"
                class="press self-start"
                :label="t('studio.templates.quick_line_add')"
                data-testid="studio-template-quick-line-add"
                @click="addLine"
              />
            </fieldset>

            <div class="switches">
              <USwitch v-model="fields.receipt_stamp" :label="t('studio.templates.builder.receipt_stamp')" :description="t('studio.templates.builder.receipt_stamp_hint')" data-testid="studio-template-quick-receipt-stamp" />
              <USwitch v-model="fields.scan_box" :label="t('studio.templates.builder.scan_box')" :description="t('studio.templates.builder.scan_box_hint')" data-testid="studio-template-quick-scan-box" />
            </div>
          </template>
        </QuickGroup>

        <!-- 2. The body and its look -->
        <QuickGroup
          name="body"
          :title="t('studio.templates.builder.groups.body')"
          :summary="summaries.body"
          :open="isOpen('body')"
          :lit="lit === 'body'"
          @update:open="setOpen('body', $event)"
          @light="light"
        >
          <fieldset class="field">
            <legend class="field-label">{{ t('studio.templates.builder.accent') }}</legend>
            <div class="swatches">
              <label v-for="swatch in ACCENTS" :key="swatch.key" class="swatch" :title="t(`studio.templates.builder.accents.${swatch.key}`)">
                <input v-model="fields.accent" type="radio" name="studio-quick-accent" :value="swatch.value" class="sr-only" :aria-label="t(`studio.templates.builder.accents.${swatch.key}`)" :data-testid="`studio-template-quick-accent-${swatch.key}`">
                <span class="swatch-dot" :style="{ background: swatch.value ?? 'var(--color-ink-900)' }" aria-hidden="true" />
              </label>
              <!-- No colour: everything in the engine's black, said in words, not a silent blank -->
              <label class="swatch-none" :title="t('studio.templates.builder.accents.none_hint')">
                <input v-model="fields.accent" type="radio" name="studio-quick-accent" :value="null" class="sr-only" :aria-label="t('studio.templates.builder.accents.none_hint')" data-testid="studio-template-quick-accent-none">
                <span class="swatch-none-dot" aria-hidden="true" />
                {{ t('studio.templates.builder.accents.none') }}
              </label>
            </div>
          </fieldset>

          <fieldset class="field">
            <legend class="field-label">{{ t('studio.templates.builder.font') }}</legend>
            <div class="segmented is-wrap">
              <label v-for="font in FONTS" :key="font" class="segment">
                <input v-model="fields.font" type="radio" name="studio-quick-font" :value="font" class="sr-only" :data-testid="`studio-template-quick-font-${font}`">
                <span>{{ t(`studio.templates.builder.fonts.${font}`) }}</span>
              </label>
            </div>
          </fieldset>

          <fieldset class="field">
            <legend class="field-label">{{ t('studio.templates.builder.numbering') }}</legend>
            <div class="segmented">
              <label v-for="kind in NUMBERINGS" :key="kind" class="segment">
                <input v-model="fields.numbering" type="radio" name="studio-quick-numbering" :value="kind" class="sr-only" :aria-label="t(`studio.templates.builder.numbering_${kind}_aria`)" :data-testid="`studio-template-quick-numbering-${kind}`">
                <span class="tabular-nums" aria-hidden="true">{{ kind === 'badge' ? '❶ ❷ ❸' : '1. 2. 3.' }}</span>
              </label>
            </div>
          </fieldset>

          <div class="switches">
            <USwitch v-model="fields.section_boxes" :label="t('studio.templates.builder.section_boxes')" data-testid="studio-template-quick-section-boxes" />
          </div>
        </QuickGroup>

        <!-- 3. The declaration and the signatures -->
        <QuickGroup
          name="sign"
          :title="t('studio.templates.builder.groups.sign')"
          :summary="summaries.sign"
          :open="isOpen('sign')"
          :lit="lit === 'sign'"
          @update:open="setOpen('sign', $event)"
          @light="light"
        >
          <UFormField :label="t('studio.templates.builder.declaration')" :help="t('studio.templates.builder.declaration_hint')" name="declaration_he">
            <UTextarea
              v-model="fields.declaration_he"
              :placeholder="fields.gender_note ? t('studio.templates.builder.declaration_default_m') : t('studio.templates.builder.declaration_default')"
              :rows="3"
              autoresize
              :maxrows="6"
              :dir="fieldDir(fields.declaration_he)"
              class="w-full"
              :maxlength="2000"
              data-testid="studio-template-quick-declaration"
            />
          </UFormField>
          <!-- A footer from a file prints no gender note, but the note's switch still sets the declaration's
               wording: the choice is offered here, with the declaration, while its wording is the usual one -->
          <fieldset v-if="fromFile.footer && !fields.declaration_he.trim()" class="field" data-testid="studio-template-quick-declaration-wording">
            <legend class="field-label">{{ t('studio.templates.builder.declaration_wording') }}</legend>
            <div class="segmented">
              <label v-for="wording in DECLARATION_WORDINGS" :key="wording.key" class="segment">
                <input v-model="fields.gender_note" type="radio" name="studio-quick-declaration-wording" :value="wording.masculine" class="sr-only" :data-testid="`studio-template-quick-declaration-wording-${wording.key}`">
                <span>{{ t(`studio.templates.builder.declaration_wording_${wording.key}`) }}</span>
              </label>
            </div>
            <p class="removed-line">{{ t('studio.templates.builder.declaration_wording_hint') }}</p>
          </fieldset>
          <div class="switches">
            <USwitch v-model="fields.applicant_signature" :label="t('studio.templates.builder.applicant_signature')" data-testid="studio-template-quick-applicant-signature" />
          </div>
        </QuickGroup>

        <!-- 4. The footer -->
        <QuickGroup
          name="footer"
          :title="t('studio.templates.builder.groups.footer')"
          :summary="summaries.footer"
          :open="isOpen('footer')"
          :lit="lit === 'footer'"
          @update:open="setOpen('footer', $event)"
          @light="light"
        >
          <div v-if="fromFile.footer" class="file-row" data-testid="studio-template-quick-footer-file">
            <p class="file-name">
              <UIcon name="i-heroicons-document-text" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span dir="auto">{{ fromFileLabel('footer') }}</span>
            </p>
            <div class="file-actions">
              <UButton color="neutral" variant="outline" size="sm" class="press" :label="t('studio.templates.builder.replace')" data-testid="studio-template-quick-footer-replace" :disabled="keeping.footer" @click="openImport('footer')" />
              <UButton color="neutral" variant="ghost" size="sm" class="press" :label="t('studio.templates.builder.back_to_build')" data-testid="studio-template-quick-footer-build" :disabled="keeping.footer" @click="backToBuild('footer')" />
            </div>
            <p v-if="removedLine('footer')" class="removed-line" data-testid="studio-template-quick-footer-removed">
              <span>{{ removedLine('footer') }}</span>
              <button type="button" class="removed-keep" :disabled="keeping.footer" data-testid="studio-template-quick-footer-keep" @click="keepNumbers('footer')">
                {{ keeping.footer ? t('studio.templates.builder.removed.keeping') : t('studio.templates.builder.removed.keep') }}
              </button>
            </p>
            <p v-if="keptNote.footer" class="removed-line" role="status" data-testid="studio-template-quick-footer-kept">{{ keptNote.footer }}</p>
            <p v-if="keepError.footer" class="text-xs text-red-700" role="alert">{{ keepError.footer }}</p>
          </div>
          <fieldset v-else class="field">
            <legend class="sr-only">{{ t('studio.templates.builder.source.legend_footer') }}</legend>
            <div class="segmented">
              <label v-for="source in SOURCES" :key="source" class="segment">
                <input v-model="sourceIntent.footer" type="radio" name="studio-quick-footer-source" :value="source" class="sr-only" :data-testid="`studio-template-quick-footer-source-${source}`" @change="chooseSource('footer', source)">
                <span>{{ t(`studio.templates.builder.source.${source}`) }}</span>
              </label>
            </div>
          </fieldset>

          <div class="switches">
            <USwitch v-model="fields.page_numbers" :label="t('studio.templates.builder.page_numbers')" data-testid="studio-template-quick-page-numbers" />
            <USwitch v-model="fields.form_number" :label="t('studio.templates.builder.form_number')" :description="t('studio.templates.builder.form_number_hint')" data-testid="studio-template-quick-form-number" />
          </div>
          <UFormField v-if="fields.form_number" :label="t('studio.templates.builder.form_code_prefix')" :help="t('studio.templates.builder.form_number_example', { example: formNumberExample })" name="form_code_prefix">
            <UInput v-model="fields.form_code_prefix" :placeholder="t('studio.templates.builder.form_code_prefix_placeholder')" :dir="fieldDir(fields.form_code_prefix)" class="w-full" :maxlength="20" data-testid="studio-template-quick-form-prefix" />
          </UFormField>
          <!-- A footer from a file has its own words: the note and the footer text are not printed over it -->
          <div v-if="!fromFile.footer" class="switches">
            <USwitch v-model="fields.gender_note" :label="t('studio.templates.builder.gender_note')" :description="t('studio.templates.builder.gender_note_hint')" data-testid="studio-template-quick-gender-note" />
          </div>
          <UFormField v-if="!fromFile.footer" :label="t('studio.templates.builder.footer_text')" name="footer_he">
            <UInput v-model="fields.footer_he" :placeholder="t('studio.templates.quick_footer_placeholder')" :dir="fieldDir(fields.footer_he)" class="w-full" :maxlength="200" data-testid="studio-template-quick-footer" />
          </UFormField>
        </QuickGroup>
      </div>

      <!-- 5. The name and the save, always in view -->
      <div class="save-bar">
        <div class="save-row">
          <UFormField :label="t('studio.templates.name_label')" name="name_he" :error="nameError || undefined" required class="name-field min-w-0">
            <UInput
              ref="nameInput"
              v-model="name"
              :placeholder="t('studio.templates.name_placeholder')"
              :dir="fieldDir(name)"
              class="w-full"
              :maxlength="120"
              data-testid="studio-template-name"
            />
          </UFormField>
          <UButton
            color="neutral"
            variant="ghost"
            icon="i-heroicons-document-text"
            class="press lg:hidden"
            :label="t('studio.templates.builder.show_page')"
            data-testid="studio-template-quick-show-page"
            @click="showPage"
          />
          <UButton
            type="submit"
            color="primary"
            icon="i-heroicons-check"
            class="press save-button ms-auto"
            :label="saving ? t('studio.templates.saving') : t('studio.templates.save')"
            :loading="saving"
            data-testid="studio-template-save"
          />
        </div>
        <p v-if="saveError" class="flex items-start gap-2 text-sm leading-6 text-red-700" role="alert" data-testid="studio-template-save-error">
          <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{{ saveError }}</span>
        </p>
      </div>
    </form>

    <QuickPageStage
      ref="stage"
      class="stage"
      :url="stageUrl"
      :page-count="stagePageCount"
      :regions="regions"
      :pending="previewPending"
      :error="previewError && !previewing"
      :lit="lit"
      :open-groups="openGroups"
      :instant="input === 'keyboard'"
      :preview-label="previewing ? t('studio.templates.builder.preview_of', { name: t(`studio.templates.builder.presets.${previewing}`) }) : ''"
      :hint="narrow ? t('studio.templates.builder.region_hint_tap') : t('studio.templates.builder.region_hint')"
      :alt="t('studio.templates.preview_alt')"
      @light="light"
      @open="openFromPage"
      @retry="refreshPreview()"
    />

    <QuickImportSheet
      v-if="importLoaded"
      v-model:open="importOpen"
      :workspace-id="workspaceId"
      :file="pendingImport"
      @file-taken="onImportTaken"
      @apply="applyImport"
      @closed="afterImport"
    />
  </div>
</template>

<script setup>
/**
 * The quick builder: "the page is the stage". The template's page, drawn by
 * the engine, large and zoomable; beside it a calm panel in the page's own
 * order (letterhead, body and look, declaration and signatures, footer),
 * each group closed to one line on what it holds, and the name and save
 * always in view. Three starting styles fill the look in one click. Pointing
 * at a group lights its place on the page, and a click on the page opens its
 * group. The page is redrawn as the fields change (debounced, one request at
 * a time and the latest after it). Saving hands the name and the fields up.
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import QuickGroup from '~/components/studio/templates/QuickGroup.vue'
import QuickPageStage from '~/components/studio/templates/QuickPageStage.vue'
import QuickPageThumb from '~/components/studio/templates/QuickPageThumb.vue'
import { studioApi } from '~/api/studio'
import { describedOutcome, normalizeCrop, numbersKeptInBand, prefixAfterCut, prefixAfterKeep, removedKinds } from '~/lib/studio/templateImport'
import { LOGO_ACCEPT, logoFileProblem } from '~/lib/studio/templates'
import {
  ACCENTS,
  FONTS,
  HEADER_LAYOUTS,
  LOGO_SIZES,
  NUMBERINGS,
  PRESETS,
  PRESET_NAMES,
  QUICK_LINES_MAX,
  applyPreset,
  bandFromFile,
  builderFields,
  formNumberExample as formNumberLine,
  builderPayload,
  matchingPreset,
  previewRetryAfterMs,
  regionsFrom,
} from '~/lib/studio/quickTemplate'
import { fieldDir } from '~/lib/studio/format'
import { readableMessage, readableServerMessage } from '~/lib/server-message'
import { whileStarting } from '~/lib/studio/power'
import { invalidateEnterpriseUsage } from '~/lib/enterprise/usage-query'

const PREVIEW_DEBOUNCE_MS = 700
/** The import sheet is its own chunk, loaded the first time a band is taken from a file. */
const QuickImportSheet = defineAsyncComponent(() => import('~/components/studio/templates/QuickImportSheet.vue'))
/** Where a band comes from: built here, or taken from an existing file. */
const SOURCES = ['build', 'file']
/** The usual declaration's two wordings: for everyone («מצהיר/ה»), or in the masculine with the gender note («מצהיר»). */
const DECLARATION_WORDINGS = [{ key: 'inclusive', masculine: false }, { key: 'masculine', masculine: true }]

const props = defineProps({
  workspaceId: { type: [String, Number], default: null },
  initialFields: { type: Object, default: null },
  initialName: { type: String, default: '' },
  saving: { type: Boolean, default: false },
  saveError: { type: String, default: '' },
  /** A file handed over to take the headers from (a PDF or image dropped on the Word path). */
  importFile: { type: Object, default: null },
})

const emit = defineEmits(['save', 'import-taken'])

const { t, locale } = useI18n()
const { forwardIcon } = useAppDirection()

// A new template starts from a style; a saved one opens as it is
const fields = reactive(builderFields(props.initialFields))
if (!fields.lines.length) fields.lines.push('')
const logoUrl = ref(props.initialFields?.logo_url ?? null)
const name = ref(props.initialName)
const nameError = ref('')
const nameInput = ref(null)

/** How the last change was made: a typed change swaps the page without the crossfade. */
const input = ref('pointer')

watch(name, () => {
  if (nameError.value && name.value.trim()) nameError.value = ''
})

function addLine() {
  if (fields.lines.length < QUICK_LINES_MAX) fields.lines.push('')
}

function removeLine(index) {
  fields.lines.splice(index, 1)
  if (!fields.lines.length) fields.lines.push('')
}

// --- Styles ---------------------------------------------------------------------

const current = computed(() => matchingPreset(fields))

function choosePreset(presetName) {
  Object.assign(fields, applyPreset({ ...fields }, presetName))
  // Its page is already drawn (the card's own render): shown at once, the next preview confirms it
  const drawn = presetRenders[presetName]
  if (drawn?.key === presetKey.value) {
    pageUrl.value = drawn.url
    pageParts.value = drawn.parts
    pageCount.value = drawn.pages
  }
  previewing.value = null
}

// --- Each style's own letterhead --------------------------------------------------

/**
 * Each style drawn once, for real, with the organisation's name, logo and
 * lines: its card shows its letterhead, and pointing at it shows its page on
 * the stage. Drawn again only when those change (debounced), one after
 * another, well under the API's limit.
 */
const presetRenders = reactive({})
const presetKey = computed(() => JSON.stringify([fields.org_name_he.trim(), fields.logo_asset_id ?? null, fields.lines.map(line => line.trim()).filter(Boolean), fields.header_image_asset_id, fields.footer_image_asset_id]))
const PRESET_DEBOUNCE_MS = 1500
const PRESET_STAGGER_MS = 700
let presetTimer = null
let presetRun = 0

function pause(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function renderPresets() {
  if (!props.workspaceId) return
  const run = ++presetRun
  const key = presetKey.value
  let first = true
  for (const presetName of PRESET_NAMES) {
    if (presetRenders[presetName]?.key === key) continue
    if (!first) await pause(PRESET_STAGGER_MS)
    first = false
    if (run !== presetRun) return
    try {
      const response = await studioApi.templates.quickPreview(props.workspaceId, builderPayload(applyPreset({ ...fields }, presetName)))
      if (run !== presetRun) return
      const pages = (Array.isArray(response?.pages) ? response.pages : []).filter(entry => entry?.url)
      if (!pages.length) continue
      const parts = Array.isArray(response?.parts) ? response.parts : []
      presetRenders[presetName] = { key, url: pages[0].url, width: Number(pages[0].width) || 595, height: Number(pages[0].height) || 842, pages: pages.length, parts }
    } catch {
      // The card keeps its drawn thumbnail
    }
  }
}

watch(presetKey, () => {
  clearTimeout(presetTimer)
  presetTimer = setTimeout(renderPresets, PRESET_DEBOUNCE_MS)
}, { immediate: true })

/** A card's shape (width / height), the same for its drawing and its sketch. */
const CARD_ASPECT = 120 / 64

/** A card's letterhead: its render from the header down, as deep as the card's shape allows (the title and the first section). */
const presetCrops = computed(() => Object.fromEntries(PRESET_NAMES.map((presetName) => {
  const drawn = presetRenders[presetName]
  const header = drawn?.parts?.find(part => part?.kind === 'header')?.box
  if (!drawn || !header) return [presetName, null]
  const x = Math.max(0, Number(header.x) - 0.02)
  const w = Math.min(1 - x, Number(header.w) + 0.04)
  const h = Math.min(1, (w * drawn.width) / CARD_ASPECT / drawn.height)
  const y = Math.min(Math.max(0, Number(header.y) - 0.012), 1 - h)
  return [presetName, {
    backgroundImage: `url("${drawn.url}")`,
    backgroundSize: `${(100 / w).toFixed(3)}% auto`,
    backgroundPosition: `${(w >= 1 ? 0 : (x / (1 - w)) * 100).toFixed(3)}% ${(h >= 1 ? 0 : (y / (1 - h)) * 100).toFixed(3)}%`,
  }]
})))

/** A style pointed at: its page on the stage for as long as it is pointed at, when it is drawn. */
const previewing = ref(null)

function previewPreset(presetName) {
  // The style in use is already on the stage: pointing at it changes nothing
  previewing.value = presetName && presetName !== current.value && presetRenders[presetName]?.key === presetKey.value ? presetName : null
}

// A pointer resting on a card shows its page; one only crossing the row does not
// flip the stage. Keyboard focus shows it at once.
const HOVER_PREVIEW_MS = 140
let hoverTimer = null

function hoverPreset(presetName) {
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(() => previewPreset(presetName), HOVER_PREVIEW_MS)
}

function focusPreset(presetName) {
  clearTimeout(hoverTimer)
  previewPreset(presetName)
}

function leavePreset() {
  clearTimeout(hoverTimer)
  previewPreset(null)
}

// --- Groups and the page --------------------------------------------------------

/** At the start, the letterhead is open: the logo and the organisation's name come first. */
const openGroups = ref(['header'])
const lit = ref(null)

function isOpen(group) {
  return openGroups.value.includes(group)
}

/** One group open at a time keeps the panel calm. */
function setOpen(group, open) {
  openGroups.value = open ? [group] : openGroups.value.filter(entry => entry !== group)
}

function light(group) {
  lit.value = group
}

/** A click on the page opens its group and brings it into view. */
function openFromPage(group) {
  setOpen(group, true)
  nextTick(() => {
    const element = document.querySelector(`[data-testid="studio-template-quick-group-${group}"]`)
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    element?.scrollIntoView?.({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    element?.querySelector('button')?.focus({ preventScroll: true })
  })
}

const accentName = computed(() => {
  if (fields.accent === null) return t('studio.templates.builder.accents.none')
  const swatch = ACCENTS.find(entry => entry.value === fields.accent)
  return swatch ? t(`studio.templates.builder.accents.${swatch.key}`) : ''
})

const formNumberExample = computed(() => formNumberLine(fields.form_code_prefix))

/** Each group closed says what it holds now, in one line. */
const summaries = computed(() => {
  const join = parts => parts.filter(Boolean).join(' · ')
  const tb = key => t(`studio.templates.builder.${key}`)
  return {
    header: fromFile.value.header ? fromFileLabel('header') : join([
      tb(`layouts.${fields.header_layout}`),
      logoUrl.value ? tb('summary.logo') : tb('summary.no_logo'),
      fields.receipt_stamp && tb('summary.receipt_stamp'),
      fields.scan_box && tb('summary.scan_box'),
    ]),
    body: join([accentName.value, tb(`fonts.${fields.font}`), tb(`numbering_${fields.numbering}_aria`), fields.section_boxes ? tb('summary.boxes') : tb('summary.open')]),
    sign: join([fields.declaration_he.trim() ? tb('summary.declaration_custom') : tb('summary.declaration_default'), fields.applicant_signature ? tb('summary.signature') : tb('summary.no_signature')]),
    footer: join([
      fromFile.value.footer && fromFileLabel('footer'),
      fields.page_numbers && tb('summary.page_numbers'),
      fields.form_number && tb('summary.form_number'),
      !fromFile.value.footer && fields.gender_note && tb('summary.gender_note'),
      !fromFile.value.footer && fields.footer_he.trim() && tb('summary.footer_text'),
    ]) || tb('summary.footer_empty'),
  }
})

// --- Bands from an existing file ---------------------------------------------------

const fromFile = computed(() => ({ header: bandFromFile(fields, 'header'), footer: bandFromFile(fields, 'footer') }))

function fromFileLabel(band) {
  const name = fields[`${band}_image_name`]
  return name ? t('studio.templates.builder.from_file', { name }) : t('studio.templates.builder.source.file')
}

/** Each group's choice as shown: "מקובץ קיים" stays chosen while its sheet is open. */
const sourceIntent = reactive({ header: fromFile.value.header ? 'file' : 'build', footer: fromFile.value.footer ? 'file' : 'build' })
/** A band put back to building here, kept for this visit: choosing the file again brings it back at once. */
const keptBands = reactive({ header: null, footer: null })
const importOpen = ref(false)
const importLoaded = ref(false)
const pendingImport = ref(null)

/** The group the sheet was opened from, and the first band it gave: where the keyboard goes back to when it closes. */
let importFrom = null
let importApplied = null

function openImport(band = null) {
  importFrom = band
  importApplied = null
  importLoaded.value = true
  importOpen.value = true
}

function afterImport() {
  const band = importApplied ?? importFrom
  // A band from a file has its row (and «החלפה»); a built one has its choice
  const target = importApplied || fromFile.value[band] ? `studio-template-quick-${band}-replace` : `studio-template-quick-${band}-source-build`
  importFrom = null
  importApplied = null
  if (!band) return
  nextTick(() => document.querySelector(`[data-testid="${target}"]`)?.focus({ preventScroll: true }))
}

function chooseSource(band, source) {
  if (source !== 'file' || fromFile.value[band]) return
  const kept = keptBands[band]
  if (kept) {
    fields[`${band}_image_asset_id`] = kept.assetId
    fields[`${band}_image_name`] = kept.name
    keptBands[band] = null
    return
  }
  openImport(band)
}

function backToBuild(band) {
  if (!fromFile.value[band]) return
  keptBands[band] = { assetId: fields[`${band}_image_asset_id`], name: fields[`${band}_image_name`] }
  fields[`${band}_image_asset_id`] = null
  fields[`${band}_image_name`] = ''
  sourceIntent[band] = 'build'
}

/** How each band from a file was cut, and what the engine took out of it (the source's own numbers), for this visit. */
const cuts = reactive({ header: null, footer: null })
const keeping = reactive({ header: false, footer: false })
const keepError = reactive({ header: '', footer: '' })
/** After "השארה כמו בקובץ": which of the template's own numbers were turned off so the page does not print them twice. */
const keptNote = reactive({ header: '', footer: '' })

/** The sheet's bands: each one taken prints from the file; one left out keeps its group as it was. */
function applyImport(result) {
  const taken = ['header', 'footer'].filter(band => result?.[band]?.assetId)
  taken.forEach((band) => {
    fields[`${band}_image_asset_id`] = result[band].assetId
    fields[`${band}_image_name`] = result[band].name ?? ''
    keptBands[band] = null
    cuts[band] = result[band].cut ? { ...result[band].cut, removed: result[band].removed ?? [], assetId: result[band].assetId, fill: null } : null
    keepError[band] = ''
    keptNote[band] = ''
  })
  // The source's own form-number prefix went with its code: the template prints it instead, unless one is set
  const coded = taken.find(band => (result[band].removedItems ?? []).some(item => item.kind === 'form_code'))
  const prefix = coded ? prefixAfterCut(fields.form_code_prefix, result[coded].removedItems) : null
  if (prefix) {
    if (cuts[coded]) cuts[coded].fill = { before: fields.form_code_prefix, value: prefix }
    fields.form_code_prefix = prefix
  }
  if (taken.length) {
    // The group the person came from stays open, when it was given a band
    importApplied = taken.includes(importFrom) ? importFrom : taken[0]
    setOpen(importApplied, true)
  }
}

/** Never a silent change to someone's header: what was removed from it, said in one line. */
function removedLine(band) {
  const cut = cuts[band]
  if (!cut || cut.assetId !== fields[`${band}_image_asset_id`]) return ''
  const kinds = removedKinds(cut.removed)
  if (!kinds.length) return ''
  const list = new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(kinds.map(kind => t(`studio.templates.builder.removed.kinds.${kind}`)))
  const replaced = (kinds.includes('page_number') && fields.page_numbers) || ((kinds.includes('form_code') || kinds.includes('version_date')) && fields.form_number)
  return [t('studio.templates.builder.removed.line', { list }), replaced ? t('studio.templates.builder.removed.replaced') : ''].filter(Boolean).join(' ')
}

/** "השארה כמו בקובץ": the same band cut again, as it is in the file. */
function keepNumbers(band) {
  const cut = cuts[band]
  if (!cut || keeping[band]) return
  keeping[band] = true
  keepError[band] = ''
  studioApi.templates.importCrop(props.workspaceId, {
    sourceId: cut.sourceId,
    page: cut.page,
    header: band === 'header' ? cut.box : null,
    footer: band === 'footer' ? cut.box : null,
    keepNumbers: true,
  })
    .then((response) => {
      // Only over the band it was asked for: one replaced or put back meanwhile is left as it is
      if (cuts[band] !== cut || fields[`${band}_image_asset_id`] !== cut.assetId) return
      const again = normalizeCrop(response)[band]
      if (!again?.assetId) throw new Error('nothing cut')
      fields[`${band}_image_asset_id`] = again.assetId
      // The file's own number is back in the band: the prefix filled in from it goes back too
      const before = prefixAfterKeep(fields.form_code_prefix, cut.fill)
      if (before !== null) fields.form_code_prefix = before
      // The band prints the file's own numbers again: the template's own go off, and the group says so
      const twice = numbersKeptInBand(cut.removed, fields)
      const off = {}
      if (twice.pageNumbers) {
        fields.page_numbers = false
        off.pages = t('studio.templates.builder.removed.kept_off_pages')
      }
      if (twice.formNumber) {
        fields.form_number = false
        off.form_number = t('studio.templates.builder.removed.kept_off_form_number')
      }
      const list = off.pages && off.form_number
        ? t('studio.templates.builder.removed.kept_off_both', off)
        : (off.pages || off.form_number || '')
      keptNote[band] = list ? t('studio.templates.builder.removed.kept_off', { list }) : ''
      cuts[band] = null
    })
    .catch((cause) => {
      keepError[band] = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.builder.removed.keep_error')
    })
    .finally(() => {
      keeping[band] = false
    })
}

// Closed without taking a band: the choice shown goes back to what the group is
watch([importOpen, fromFile], () => {
  if (importOpen.value) return
  sourceIntent.header = fromFile.value.header ? 'file' : 'build'
  sourceIntent.footer = fromFile.value.footer ? 'file' : 'build'
})

function onImportTaken() {
  pendingImport.value = null
  emit('import-taken')
}

watch(() => props.importFile, (file) => {
  if (!file) return
  pendingImport.value = file
  openImport()
}, { immediate: true })

// --- Described in words ---------------------------------------------------------------

/** «תיאור במילים» shows only when the server says it is on (a switch it can turn without a release); off until it does. */
const describeAvailable = ref(props.initialFields?.describe_available === true)
const describeText = ref('')
const describing = ref(false)
const describeError = ref('')
/** The last description applied: what it changed, and the fields as they were before it. */
const described = ref(null)
let describeController = null

function describedValue(key) {
  return key === 'lines' ? fields.lines.map(line => line.trim()).filter(Boolean) : fields[key]
}

/** The line stays while what it describes is still on the page; a hand change to those fields retires it. */
const describeActive = computed(() => Boolean(described.value)
  && Object.entries(described.value.applied).every(([key, value]) => JSON.stringify(describedValue(key)) === JSON.stringify(value)))

const describeLine = computed(() => {
  if (!described.value) return ''
  // The server's line names each change in the panel's own words ("גופן Times New Roman"); ours is the fallback
  if (described.value.summary) return described.value.summary
  const list = described.value.changes
    .map(change => (change.key === 'preset'
      ? t('studio.templates.builder.describe.changed.preset', { name: t(`studio.templates.builder.presets.${change.preset}`) })
      : t(`studio.templates.builder.describe.changed.${change.key}`, { count: change.count ?? 1 }, change.count ?? 1)))
    .join(', ')
  return t('studio.templates.builder.describe.updated', { list })
})

function setFields(values) {
  Object.entries(values).forEach(([key, value]) => {
    if (key === 'lines') fields.lines.splice(0, fields.lines.length, ...(value.length ? value : ['']))
    else fields[key] = value
  })
}

function describe() {
  const text = describeText.value.trim()
  if (!text || describing.value || !props.workspaceId) return
  describeController?.abort()
  const own = new AbortController()
  describeController = own
  describing.value = true
  describeError.value = ''
  studioApi.templates.quickDescribe(props.workspaceId, text, builderPayload(fields), { signal: own.signal })
    .then((response) => {
      if (own.signal.aborted) return
      // The style it names first, then its fields: one «ביטול» puts both back
      const outcome = describedOutcome(response, fields)
      if (!Object.keys(outcome.applied).length) {
        described.value = null
        describeError.value = t('studio.templates.builder.describe.nothing')
        return
      }
      const before = Object.fromEntries(Object.keys(outcome.applied).map(key => [key, JSON.parse(JSON.stringify(describedValue(key) ?? null))]))
      setFields(outcome.applied)
      const summary = readableMessage(response?.summary_he, { locale: locale.value }) || ''
      // The words stay in the field, to adjust and send again
      described.value = { applied: outcome.applied, before, changes: outcome.changes, summary }
    })
    .catch((cause) => {
      if (own.signal.aborted) return
      describeError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.builder.describe.error')
    })
    .finally(() => {
      if (describeController === own) describing.value = false
      invalidateEnterpriseUsage()
    })
}

function undoDescribe() {
  if (!described.value) return
  setFields(described.value.before)
  described.value = null
}

// --- The logo -------------------------------------------------------------------

const logoInput = ref(null)
const logoUploading = ref(false)
const logoError = ref('')

function onLogo(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  if (!file) return
  const problem = logoFileProblem(file)
  if (problem) {
    logoError.value = t(`studio.templates.${problem}`)
    return
  }
  logoError.value = ''
  logoUploading.value = true
  studioApi.templates.uploadAsset(props.workspaceId, file)
    .then((response) => {
      fields.logo_asset_id = response?.asset_id ?? null
      // A new logo is described afresh, by the organisation's name.
      fields.logo_alt_he = ''
      logoUrl.value = response?.url ?? null
    })
    .catch((cause) => {
      logoError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.quick_logo_error')
    })
    .finally(() => {
      logoUploading.value = false
    })
}

function removeLogo() {
  fields.logo_asset_id = null
  fields.logo_alt_he = ''
  logoUrl.value = null
}

// --- The live page --------------------------------------------------------------

const payload = computed(() => builderPayload(fields))
const pageUrl = ref(null)
const pageParts = ref([])
const pageCount = ref(1)
const regions = computed(() => regionsFrom(pageParts.value, fields))

/** The stage shows the style pointed at, else the template as it is now. */
const stageUrl = computed(() => (previewing.value ? presetRenders[previewing.value]?.url : null) ?? pageUrl.value)
const stagePageCount = computed(() => (previewing.value ? presetRenders[previewing.value]?.pages : null) ?? pageCount.value)

const narrow = useMediaQuery('(max-width: 1023px)')
const stage = ref(null)

/** On a phone the page sits above the panel: back to it from the sticky row. */
function showPage() {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  stage.value?.$el?.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' })
}
const previewPending = ref(false)
const previewError = ref(false)
let timer = null
let controller = null
// One page drawn at a time (the engine takes 2 to 4 seconds), and the latest
// fields after it: changes never queue more than one, under the API's limit.
let inFlight = false
let queued = false
// Refused as too many at once (429): asked once more after the server's wait, the page «מעדכנים…» meanwhile
let retryTimer = null

function refreshPreview({ again = false } = {}) {
  if (!props.workspaceId) return
  // A change made while the server asked to wait goes with the one more ask, which sends the latest fields
  if (retryTimer) return
  if (inFlight) {
    queued = true
    return
  }
  inFlight = true
  queued = false
  const own = new AbortController()
  controller = own
  previewPending.value = true
  const previewWorkspace = props.workspaceId
  const previewBody = payload.value
  whileStarting(() => studioApi.templates.quickPreview(previewWorkspace, previewBody, { signal: own.signal }), { signal: own.signal })
    .then((response) => {
      if (typeof response?.describe_available === 'boolean') describeAvailable.value = response.describe_available
      const page = (Array.isArray(response?.pages) ? response.pages : []).find(entry => entry?.url)
      if (page) {
        pageUrl.value = page.url
        pageParts.value = Array.isArray(response?.parts) ? response.parts : []
        pageCount.value = (Array.isArray(response?.pages) ? response.pages : []).filter(entry => entry?.url).length || 1
      }
      previewError.value = !page
    })
    .catch((cause) => {
      if (own.signal.aborted) return
      // Too many at once (429): the server says the preview updates in a few seconds, and it does, asked once more
      const wait = previewRetryAfterMs(cause, { retried: again })
      if (wait !== null) {
        queued = false
        // The page is updating, so an earlier failure's line gives way meanwhile
        previewError.value = false
        retryTimer = setTimeout(() => {
          retryTimer = null
          if (props.workspaceId) refreshPreview({ again: true })
          else previewPending.value = false
        }, wait)
        return
      }
      // The engine busy or down (503), or still too many: the last page stays, with a line.
      previewError.value = true
    })
    .finally(() => {
      inFlight = false
      controller = null
      if (own.signal.aborted) return
      if (queued) {
        refreshPreview()
        return
      }
      // Still updating while the one more ask waits
      if (!retryTimer) previewPending.value = false
    })
}

watch(() => JSON.stringify(payload.value), () => {
  clearTimeout(timer)
  timer = setTimeout(refreshPreview, PREVIEW_DEBOUNCE_MS)
})

watch(() => props.workspaceId, (id) => {
  if (id) refreshPreview()
}, { immediate: true })

onBeforeUnmount(() => {
  clearTimeout(timer)
  clearTimeout(retryTimer)
  clearTimeout(presetTimer)
  clearTimeout(hoverTimer)
  describeController?.abort()
  presetRun += 1
  controller?.abort()
})

// --- Saving ---------------------------------------------------------------------

function submit() {
  if (props.saving) return
  const trimmed = name.value.trim()
  if (!trimmed) {
    nameError.value = t('studio.templates.name_required')
    nameInput.value?.inputRef?.focus?.()
    return
  }
  emit('save', { name: trimmed, fields: payload.value })
}
</script>

<style scoped>
.builder {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.25rem;
  align-items: start;
}

@media (min-width: 1024px) {
  .builder {
    grid-template-columns: minmax(20rem, 24rem) minmax(0, 1fr);
  }

  .builder.has-lead {
    grid-template-rows: auto 1fr;
    row-gap: 1rem;
  }

  .has-lead > .lead {
    grid-column: 1;
    grid-row: 1;
  }

  .has-lead > .panel {
    grid-column: 1;
    grid-row: 2;
  }

  .has-lead > .stage {
    grid-column: 2;
    grid-row: 1 / span 2;
  }

  /* The stage keeps the screen's height beside the panel; the page fits it, larger with the zoom */
  .stage {
    position: sticky;
    top: 1rem;
    max-height: calc(100dvh - 2rem);
  }
}

@media (max-width: 1023px) {
  .lead {
    order: -2;
  }

  .stage {
    order: -1;
  }
}

.panel {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1rem;
}

.panel-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-ink-900);
}

.presets {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.preset-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.preset,
.layout {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0.375rem;
  border-radius: var(--radius-xl);
  background: #fff;
  padding: 0.5rem;
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  cursor: pointer;
  transition: transform 160ms var(--ease-out), box-shadow 150ms ease, background-color 150ms ease;
}

.preset:active,
.layout:active,
.swatch:active,
.segment:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .preset:hover,
  .layout:hover {
    box-shadow: inset 0 0 0 1px var(--color-ink-300);
  }
}

/* The style whose page the stage is showing for now */
.preset.is-previewing {
  box-shadow: inset 0 0 0 1px var(--color-brand-300);
}

.preset[aria-checked='true'],
.layout:has(input:checked) {
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
}

.preset:focus-visible,
.layout:has(input:focus-visible),
.segment:has(input:focus-visible),
.swatch:has(input:focus-visible) {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

/* A style's card: its own letterhead, drawn for real, or a drawn thumbnail until then */
.preset-letterhead {
  display: block;
  width: 100%;
  aspect-ratio: 120 / 64;
  border-radius: var(--radius-sm);
  background-color: #fff;
  background-repeat: no-repeat;
  box-shadow: 0 0 0 1px var(--color-ink-200);
}

.preset-thumb {
  width: 100%;
  aspect-ratio: 120 / 64;
  border-radius: var(--radius-sm);
}

.preset-name,
.layout-name {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-ink-800);
}

.preset-note {
  font-size: var(--text-xs);
  color: var(--color-ink-600);
}

/* Described in words: one field under the styles, and one line on what it changed */
.describe {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.describe-field {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
}

.describe-note {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.375rem;
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.describe-note.is-done {
  color: var(--color-ink-800);
}

.describe-note.is-error {
  color: var(--color-red-700);
}

.describe-undo {
  border-radius: var(--radius-sm);
  font-weight: 600;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.describe-undo:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

/* A band taken from a file: what it is from, and the two ways on */
.file-row {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  border-radius: var(--radius-xl);
  background: color-mix(in oklab, var(--color-brand-50) 70%, white);
  padding: 0.75rem;
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.file-name {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.5;
  color: var(--color-ink-900);
  overflow-wrap: anywhere;
}

.file-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

/* What was removed from the file's band, said plainly, with the way to keep it */
.removed-line {
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-ink-700);
  text-wrap: pretty;
}

.removed-keep {
  margin-inline-start: 0.375rem;
  border-radius: var(--radius-sm);
  font-weight: 600;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.removed-keep:disabled {
  color: var(--color-ink-500);
  text-decoration: none;
}

.removed-keep:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.groups {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}

.field-label {
  margin-bottom: 0.125rem;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-ink-800);
}

.logo-well {
  display: flex;
  height: 4rem;
  width: 4rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--radius-xl);
  background: var(--color-ink-50);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
}

.layout-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.layout-thumb {
  width: 100%;
  max-width: 6rem;
  margin-inline: auto;
}

.segmented {
  display: inline-flex;
  flex-wrap: nowrap;
  align-self: flex-start;
  gap: 0.25rem;
  border-radius: var(--radius-lg);
  background: var(--color-ink-50);
  padding: 0.25rem;
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
}

.segmented.is-wrap {
  flex-wrap: wrap;
}

.segment {
  display: inline-flex;
  min-height: 2rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  padding-inline: 0.75rem;
  font-size: var(--text-sm);
  color: var(--color-ink-700);
  cursor: pointer;
  transition: transform 160ms var(--ease-out), background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.segment:has(input:checked) {
  background: #fff;
  font-weight: 600;
  color: var(--color-ink-900);
  box-shadow: var(--shadow-xs), inset 0 0 0 1px var(--color-ink-200);
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.swatch {
  display: inline-flex;
  height: 2.25rem;
  width: 2.25rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-full);
  cursor: pointer;
  transition: transform 160ms var(--ease-out), box-shadow 150ms ease;
}

.swatch-dot {
  height: 1.625rem;
  width: 1.625rem;
  border-radius: var(--radius-full);
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.08);
}

.swatch:has(input:checked) {
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
}

.swatch-none {
  display: inline-flex;
  height: 2.25rem;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--radius-full);
  padding-inline: 0.75rem;
  font-size: var(--text-sm);
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  cursor: pointer;
  transition: transform 160ms var(--ease-out), box-shadow 150ms ease, color 150ms ease;
}

.swatch-none-dot {
  height: 0.625rem;
  width: 0.625rem;
  border-radius: var(--radius-full);
  background: var(--color-ink-900);
}

.swatch-none:active {
  transform: scale(0.97);
}

.swatch-none:has(input:checked) {
  font-weight: 600;
  color: var(--color-ink-900);
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
}

.swatch-none:has(input:focus-visible) {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.switches {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.press {
  transition: transform 160ms var(--ease-out), background-color 150ms ease, color 150ms ease;
}

.press:active {
  transform: scale(0.97);
}

/* The name and the save stay in view at the panel's foot, on a phone at the screen's */
.save-bar {
  position: sticky;
  bottom: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  border-radius: var(--radius-xl);
  background: color-mix(in oklab, white 94%, transparent);
  padding: 0.875rem;
  padding-block-end: max(0.875rem, env(safe-area-inset-bottom));
  box-shadow: inset 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
  backdrop-filter: blur(8px);
}

.save-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem;
}

.save-row :deep(.save-button) {
  min-height: 2.25rem;
}

/* On a phone the name takes its own line, the two buttons share the next */
.name-field {
  flex: 1 1 100%;
}

@media (min-width: 1024px) {
  .name-field {
    flex: 1 1 0%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .preset,
  .layout,
  .segment,
  .swatch,
  .press {
    transition: none;
  }
}
</style>
