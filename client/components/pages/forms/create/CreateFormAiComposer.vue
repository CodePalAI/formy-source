<template>
  <div
    class="ai-composer relative flex min-h-[100dvh] flex-col overflow-hidden bg-surface-muted text-ink-900"
    :inert="isOverlayOpen || undefined"
  >
    <header class="ai-composer__header relative border-b border-ink-100/80">
      <div class="ai-composer__header-inner mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2 text-sm font-semibold tracking-tight text-ink-800">
          <img src="/img/logo-96.png" alt="" width="24" height="24" class="h-6 w-6" aria-hidden="true">
          <span class="truncate" translate="no">Formy</span>
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          :leading-icon="backIcon"
          :label="t('forms.create.ai.back')"
          class="-me-2 shrink-0 text-ink-500 hover:text-ink-900"
          :disabled="isOverlayOpen"
          data-testid="ai-composer-back"
          @click="emit('choose-another')"
        />
      </div>
    </header>

    <div
      class="ai-composer__stage relative mx-auto w-full max-w-3xl flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-8 lg:pb-[calc(3rem+env(safe-area-inset-bottom))] sm:pt-12"
      :class="{ 'is-launching': isOverlayOpen }"
    >
      <!--
        One line, and then the box.
        This opened with a pill reading "create with AI", a 2.75rem headline and
        a two-line subtitle — three ways of saying what the button that got you
        here already said, above the only control that matters. The heading is
        the question the box answers, at the size of a question.
      -->
      <section class="ai-composer__reveal text-center" style="--reveal-delay: 0ms">
        <h1 class="text-balance text-3xl font-semibold leading-[1.15] tracking-[-0.025em] text-ink-950 sm:text-4xl">
          {{ headline }}
        </h1>
        <p class="mx-auto mt-3 max-w-xl text-pretty text-base leading-7 text-ink-600">
          {{ subtitle }}
        </p>
      </section>

      <section v-if="!currentWorkspace" class="mt-8 rounded-3xl border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
        <div
          v-if="isWorkspaceLoading"
          role="status"
          aria-live="polite"
          data-testid="ai-composer-workspace-loading"
        >
          <USkeleton class="h-5 w-48 max-w-full" />
          <USkeleton class="mt-4 h-36 w-full rounded-xl" />
          <p class="mt-4 text-sm text-ink-600">{{ t('common.loading') }}</p>
        </div>
        <div v-else role="alert" data-testid="ai-composer-workspace-error">
          <h2 class="text-lg font-semibold">{{ t('dashboard.workspace.load_error_title') }}</h2>
          <p class="mt-2 text-sm leading-6 text-ink-600">{{ t('dashboard.workspace.load_error_body') }}</p>
          <div class="mt-5 flex flex-wrap gap-3">
            <UButton
              :label="t('common.retry')"
              data-testid="ai-composer-workspace-retry"
              @click="retryWorkspace"
            />
            <UButton color="neutral" variant="outline" :to="{ name: 'home' }" :label="t('welcome.to_dashboard')" />
          </div>
        </div>
      </section>

      <!-- Disabled AI is not a paid-plan lock: every plan includes generation. -->
      <section
        v-else-if="!canUseAi"
        class="ai-composer__reveal mt-8 rounded-3xl border border-ink-200 bg-white p-6 shadow-sm sm:p-8"
        style="--reveal-delay: 70ms"
        data-testid="ai-composer-locked"
      >
        <div class="flex items-start gap-4">
          <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink-100 text-ink-700" aria-hidden="true">
            <UIcon name="i-heroicons-lock-closed" class="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-ink-950">
              {{ t('forms.create.ai.composer.locked_title') }}
            </h2>
            <p class="mt-1 text-sm leading-6 text-ink-600">
              {{ t('forms.create.ai.composer.locked_body') }}
            </p>
          </div>
        </div>

        <ul class="mt-5 grid gap-2.5 sm:grid-cols-2">
          <li
            v-for="benefit in lockedBenefits"
            :key="benefit"
            class="flex items-start gap-2 text-sm leading-6 text-ink-700"
          >
            <UIcon name="i-heroicons-check-circle-solid" class="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <span>{{ benefit }}</span>
          </li>
        </ul>

        <div class="mt-6 flex flex-col gap-2 sm:flex-row">
          <UButton
            color="primary"
            size="lg"
            icon="i-heroicons-sparkles"
            :label="t('forms.create.ai.composer.locked_cta')"
            class="justify-center"
            data-testid="ai-composer-plan-details"
            @click="openPlanDetails"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="lg"
            :label="t('forms.create.ai.composer.locked_secondary')"
            class="justify-center"
            data-testid="ai-composer-locked-blank"
            @click="startBlank"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            :label="t('forms.create.base.browse_templates')"
            :to="{ name: 'templates', state: { ref: 'forms_create_ai_locked' } }"
            class="justify-center"
            data-testid="ai-composer-locked-templates"
          />
        </div>
      </section>

      <section v-else class="ai-composer__workspace ai-composer__reveal mt-7 sm:mt-9" style="--reveal-delay: 70ms">
        <!--
          Off-screen rather than hidden: a `display:none` input cannot be
          opened by every browser we ship to, and the picker is the only way in
          on a desktop without drag-and-drop.
        -->
        <input
          ref="fileInput"
          type="file"
          multiple
          :accept="attachments.accept"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          data-testid="ai-composer-file-input"
          @change="pickFiles"
        >
        <input
          v-if="canCaptureDocument"
          ref="cameraInput"
          type="file"
          accept="image/*"
          capture="environment"
          class="sr-only"
          tabindex="-1"
          aria-hidden="true"
          data-testid="ai-composer-camera-input"
          @change="pickFiles"
        >

        <form
          class="ai-composer__form"
          @submit.prevent="generate"
          @dragenter.prevent="onDragOverComposer"
          @dragover.prevent="onDragOverComposer"
          @dragleave="onDragLeaveComposer"
          @drop.prevent="dropDocument"
        >
          <!--
            One surface, not two. This was a bordered card containing a second
            bordered field, which is what a settings panel looks like and not
            what anyone who has used an assistant expects to type into. The
            shell *is* the input: the field is transparent inside it, and the
            controls sit on its floor where the writing ends.
          -->
          <div class="ai-composer__shell" :class="{ 'is-dropping': isDraggingDocument, 'is-invalid': isPromptOverLimit }">
            <!--
              The heading above already asks the question this label repeated
              word for word. Kept for screen readers, which land on the field
              without having heard the heading.
            -->
            <label id="ai-composer-prompt-label" for="ai-composer-prompt" class="sr-only">
              {{ t('forms.create.ai.composer.prompt_label') }}
            </label>
            <!--
              No `maxlength`. The browser enforces it by silently truncating a
              paste, which is how a fifth of every prompt ever written here was
              cut off mid-word without the author being told. The ceiling is
              checked below instead: over-long text is kept and counted, and
              only the submit button is withheld.
            -->
            <textarea
              id="ai-composer-prompt"
              ref="promptField"
              v-model="prompt"
              :dir="fieldDir(prompt)"
              :placeholder="t('forms.create.ai.prompt_placeholder')"
              rows="2"
              :aria-invalid="isPromptOverLimit || undefined"
              :aria-describedby="isPromptNearLimit || isPromptOverLimit
                ? 'ai-composer-prompt-help ai-composer-prompt-count'
                : 'ai-composer-prompt-help'"
              class="ai-composer__field resize-none"
              data-testid="ai-composer-prompt"
              @keydown="handlePromptKeydown"
              @input="replacedPrompt = null"
            />

            <AiAttachmentTray
              class="ai-composer__tray"
              :items="attachments.items.value"
              :limit="attachments.limit.value"
              :is-full="attachments.isFull.value"
              :refusal="attachmentRefusal"
              :target-plan="attachments.targetPlan.value"
              @remove="removeAttachment"
              @retry="attachments.retry"
              @upgrade="requestUpgrade"
            />
            <DocumentConversionNote
              v-if="attachments.items.value.length"
              class="px-4 pb-2"
              :limits="aiLimits?.document_conversion"
            />

            <!--
              The floor of the box: what you can add at one end, what you do
              with it at the other. Send lives inside the field, a thumb away
              from the last word typed, instead of in a bar further down that
              had to be found again after the writing was finished.
            -->
            <div class="ai-composer__toolbar">
              <div class="ai-composer__tools">
                <button
                  type="button"
                  class="ai-composer__tool"
                  :disabled="attachments.isFull.value"
                  :aria-label="t('forms.create.ai.composer.document_shortcut')"
                  :title="t('forms.create.ai.composer.document_shortcut')"
                  data-testid="ai-composer-attach"
                  @click="fileInput?.click()"
                >
                  <UIcon name="i-heroicons-paper-clip" class="size-[18px]" aria-hidden="true" />
                </button>
                <button
                  v-if="canCaptureDocument"
                  type="button"
                  class="ai-composer__tool"
                  :disabled="attachments.isFull.value"
                  :aria-label="t('forms.create.ai.document.capture')"
                  :title="t('forms.create.ai.document.capture')"
                  data-testid="ai-composer-capture"
                  @click="cameraInput?.click()"
                >
                  <UIcon name="i-heroicons-camera" class="size-[18px]" aria-hidden="true" />
                </button>
              </div>

              <div class="ai-composer__actions">
                <!--
                  Only once it can change a decision. A 12,000-character
                  ceiling is not a budget anyone describing a contact form is
                  spending, so at 40 characters the counter is a number with
                  nothing to say. Announced rather than `aria-hidden` when it
                  does appear, because by then it is the reason the form will
                  not submit.
                -->
                <p
                  v-if="isPromptNearLimit || isPromptOverLimit"
                  id="ai-composer-prompt-count"
                  class="text-xs tabular-nums"
                  :class="isPromptOverLimit ? 'font-semibold text-red-600' : 'text-amber-600'"
                  data-testid="ai-composer-prompt-count"
                >
                  {{ promptLength.toLocaleString() }}/{{ AI_PROMPT_MAX_LENGTH.toLocaleString() }}
                </p>
                <button
                  v-if="!requiresUpgrade"
                  type="submit"
                  class="ai-composer__send"
                  :disabled="!canSubmit"
                  :aria-label="t('forms.create.ai.generate')"
                  :title="t('forms.create.ai.generate')"
                  data-testid="ai-composer-submit"
                >
                  <UIcon name="i-heroicons-arrow-up" class="size-5" aria-hidden="true" />
                </button>
              </div>
            </div>

            <!--
              The filling experience, on the box it shapes rather than under
              "more options". Docked on the shell's floor so it reads as part
              of the request, and separated by a hairline so it does not read
              as part of the writing.
            -->
            <div class="ai-composer__style">
              <AiStyleSwitch
                :model-value="selectedStyle"
                :source="styleSource"
                @update:model-value="chooseStyle"
              />
            </div>
          </div>

          <!--
            Says how much to remove, not merely that there is too much. The
            author who reaches this has pasted a specification they care about,
            and "shorten it" without a number is a search rather than an edit.
          -->
          <p
            v-if="isPromptOverLimit"
            class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm leading-6 text-red-700"
            role="alert"
            data-testid="ai-composer-prompt-over-limit"
          >
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{{ t('forms.create.ai.composer.prompt_over_limit', { count: promptOverBy.toLocaleString() }) }}</span>
          </p>

          <!--
            One quiet line under the box, the way every assistant people
            already use captions its composer. It carries the field's own
            `aria-describedby`, so it cannot become decoration.
          -->
          <div class="ai-composer__meta">
            <!-- The clip sits beside the hint, outside the span the field is
                 described by, so a screen reader hears the hint alone. -->
            <p>
              <span id="ai-composer-prompt-help">{{ t('forms.create.ai.composer.prompt_hint') }}</span>
              {{ ' ' }}
              <button
                type="button"
                class="ai-composer__video"
                aria-haspopup="dialog"
                data-testid="ai-composer-video"
                @click="onboardingVideo?.show()"
              >
                {{ t('forms.create.video.composer_link') }}
              </button>
              <CreateOnboardingVideo ref="onboardingVideo" surface="ai_composer" />
            </p>
            <p class="ai-composer__meta-end">
              <!-- The shortcut is a Latin/symbol run inside Hebrew copy, so it
                   needs its own bidi context or "⌘ + Enter" reorders. -->
              <span class="hidden sm:inline">{{ t('forms.create.ai.composer.shortcut_hint', { shortcut: isolate(submitShortcut) }) }}</span>
              <!-- What is left, before it is spent. The first sign of running
                   out used to be a refused request, which reads as the feature
                   breaking rather than a limit being reached. Once it *is*
                   spent the card below says so plainly, and repeating "0 left"
                   here would just be the same news twice. -->
              <span
                v-if="hasQuotaFigure && !isExhausted"
                class="tabular-nums sm:ms-2 sm:border-s sm:border-ink-200 sm:ps-2"
                data-testid="ai-composer-quota"
              >
                {{ quotaSentence }}
              </span>
            </p>
          </div>

          <AiFreeLimitsNotice
            v-if="showFreeLimits && !requiresUpgrade && !generationFailure"
            :workspace="currentWorkspace"
            :prompt="prompt"
          />

          <!--
            A failure says which kind it was and what to do next, beside the
            box: the provider being down is not the author's to fix, a busy one
            is worth a minute, and either way there is a form to be made
            without it. What survived it - the files, the allowance - is said
            only when it is true for this author.
          -->
          <div
            v-if="generationFailure"
            class="ai-composer__notice rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:px-5"
            role="alert"
            data-testid="ai-composer-failure"
            :data-code="generationFailure"
          >
            <p class="flex items-start gap-2 text-sm font-semibold leading-6 text-amber-950">
              <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{{ t(`forms.create.ai.failure.${generationFailure}_title`) }}</span>
            </p>
            <p class="mt-1 ps-6 text-sm leading-6 text-amber-900">
              {{ t(`forms.create.ai.failure.${generationFailure}_body`) }}
            </p>
            <p
              v-if="failureReassurance"
              class="mt-1 ps-6 text-sm leading-6 text-amber-900"
              data-testid="ai-composer-failure-reassurance"
            >
              {{ failureReassurance }}
            </p>
            <div class="mt-3 flex flex-wrap gap-2 ps-6">
              <!-- Down for everyone: a retry in the next minutes will fail the
                   same way, so the blank form leads. -->
              <UButton
                v-if="generationFailure === 'ai_unavailable'"
                size="sm"
                color="primary"
                class="min-h-9"
                :label="t('forms.create.ai.failure.start_blank')"
                data-testid="ai-composer-failure-blank"
                @click="startBlank"
              />
              <UButton
                size="sm"
                :color="generationFailure === 'ai_unavailable' ? 'neutral' : 'primary'"
                :variant="generationFailure === 'ai_unavailable' ? 'outline' : 'solid'"
                icon="i-heroicons-arrow-path"
                class="min-h-9"
                :label="t('forms.create.ai.failure.retry')"
                data-testid="ai-composer-failure-retry"
                @click="retryAfterFailure"
              />
              <UButton
                v-if="generationFailure !== 'ai_unavailable'"
                size="sm"
                color="neutral"
                variant="outline"
                class="min-h-9"
                :label="t('forms.create.ai.failure.start_blank')"
                data-testid="ai-composer-failure-blank"
                @click="startBlank"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                class="min-h-9"
                :label="t('forms.create.base.browse_templates')"
                :to="{ name: 'templates', state: { ref: 'forms_create_ai_failure' } }"
                data-testid="ai-composer-failure-templates"
              />
            </div>
          </div>

          <p
            v-else-if="generationError"
            class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm leading-6 text-red-700"
            role="alert"
            data-testid="ai-composer-error"
          >
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{{ generationError }}</span>
          </p>

          <!--
            Three, not six, and a tone below the box they fill. They were nouns
            for things you might make - "event registration" - which reads as a
            button that makes one, so each now names the artifact it writes a
            sentence about instead.
          -->
          <div class="ai-composer__ideas">
            <p id="ai-composer-ideas-label" class="ai-composer__ideas-label">
              {{ t('forms.create.ai.composer.ideas_label') }}
            </p>
            <ul class="ai-composer__ideas-list" aria-labelledby="ai-composer-ideas-label">
              <li v-for="idea in ideas" :key="idea.key">
                <button
                  type="button"
                  class="ai-composer__idea"
                  :data-testid="`ai-composer-idea-${idea.key}`"
                  @click="applyIdea(idea)"
                >
                  {{ idea.label }}
                </button>
              </li>
            </ul>
          </div>

          <div v-if="replacedPrompt !== null" class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand-50 px-3 py-2" role="status">
            <span class="text-xs leading-5 text-brand-800">{{ t('forms.create.ai.composer.idea_applied') }}</span>
            <UButton color="primary" variant="ghost" size="sm" :label="t('forms.create.ai.composer.restore_prompt')" data-testid="ai-composer-undo-idea" @click="restorePrompt" />
          </div>

          <!--
            Out of quota. Previously the only signal was the submit button
            quietly becoming an upgrade button, which reads as the feature
            having broken rather than a monthly limit having been reached. Say
            which it is, what happens next, and - since being out of AI is not
            being out of options - the way on that costs nothing.
          -->
          <div
            v-if="requiresUpgrade"
            class="ai-composer__notice rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 sm:px-5"
            role="status"
            data-testid="ai-composer-exhausted"
          >
            <p class="flex items-start gap-2 text-sm font-semibold leading-6 text-amber-950">
              <UIcon name="i-heroicons-battery-0" class="mt-1 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{{ quotaExhaustedTitle }}</span>
            </p>
            <p class="mt-1 ps-6 text-sm leading-6 text-amber-900">
              {{ quotaExhaustedBody }}
            </p>
            <div class="mt-3 flex flex-wrap items-center gap-2 ps-6">
              <UButton
                v-if="canUpgradeQuota"
                color="primary"
                size="sm"
                icon="i-heroicons-sparkles"
                class="min-h-9"
                :label="t('ai_quota.exhausted_cta')"
                data-testid="ai-composer-exhausted-upgrade"
                @click="requestUpgrade"
              />
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                :label="t('forms.create.base.blank_form')"
                class="min-h-9"
                data-testid="ai-composer-blank"
                @click="startBlank"
              />
            </div>
          </div>

          <!--
            Folded away on every screen, not only small ones. What happens when
            the description leaves something open has a default the flow
            applies and names here, so leaving it open spent the widest part
            of the composer on a decision almost nobody arrives wanting to
            make. The filling experience used to live here too; it is on the
            box now, where it is seen.
          -->
          <div class="ai-composer__settings">
            <button
              type="button"
              class="ai-composer__settings-toggle"
              :aria-expanded="settingsOpen"
              aria-controls="ai-composer-settings"
              data-testid="ai-composer-settings-toggle"
              @click="settingsOpen = !settingsOpen"
            >
              <UIcon name="i-heroicons-adjustments-horizontal" class="size-4 shrink-0" aria-hidden="true" />
              <span class="font-medium">{{ t('forms.create.ai.composer.settings') }}</span>
              <span class="ai-composer__settings-summary">{{ selectedModeLabel }}</span>
              <UIcon :name="settingsOpen ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'" class="size-4 shrink-0" aria-hidden="true" />
            </button>

            <div id="ai-composer-settings" v-show="settingsOpen" class="ai-composer__settings-panel">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div class="flex items-center gap-1.5">
                  <span id="ai-mode-label" class="text-sm font-semibold text-ink-900">
                    {{ t('forms.create.ai.mode.label') }}
                  </span>
                  <UPopover :content="{ side: 'top', align: 'center' }">
                    <button
                      type="button"
                      class="flex h-6 w-6 items-center justify-center rounded-full text-ink-400 transition-colors hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      :aria-label="t('forms.create.ai.mode.tip_title')"
                      data-testid="ai-mode-tip"
                    >
                      <UIcon name="i-heroicons-information-circle" class="h-4 w-4" aria-hidden="true" />
                    </button>
                    <template #content>
                      <div class="max-w-xs p-3 text-xs leading-5">
                        <p class="font-semibold text-ink-900">{{ t('forms.create.ai.mode.interactive_label') }}</p>
                        <p class="mt-0.5 text-ink-600">{{ t('forms.create.ai.mode.interactive_tip') }}</p>
                        <p class="mt-2.5 font-semibold text-ink-900">{{ t('forms.create.ai.mode.automatic_label') }}</p>
                        <p class="mt-0.5 text-ink-600">{{ t('forms.create.ai.mode.automatic_tip') }}</p>
                      </div>
                    </template>
                  </UPopover>
                </div>

                <SegmentedControl
                  v-model="selectedMode"
                  :options="modeOptions"
                  :aria-label="t('forms.create.ai.mode.aria_label')"
                  size="touch"
                  data-testid="ai-mode-control"
                  @update:model-value="rememberMode"
                />
              </div>
            </div>
          </div>
        </form>
      </section>
    </div>

    <AiGenerationOverlay
      :open="isOverlayOpen"
      :completed="generationCompleted"
      :attachment-count="generatingAttachmentCount"
      :resumed="resumedRun"
      :elapsed-offset="resumedElapsedSeconds"
      cancellable
      @cancel="cancelGeneration"
    />
  </div>
</template>

<script setup>
/**
 * Dedicated AI-first create screen.
 *
 * Reached from any "create with AI" entry point (`/forms/create?base=ai`).
 * Previously that intent landed on the generic starting-point list, where AI
 * was one collapsed row among five — the destination contradicted the click.
 * This screen keeps the promise: the prompt is the page, the wait is narrated,
 * and an account with AI disabled gets an honest locked state instead of a silent
 * downgrade to the generic chooser.
 *
 * "The prompt is the page" had stopped being true. Around one textarea sat a
 * badge, a 2.75rem headline, a subtitle, a dashed upload panel with its own
 * primary button, a titled panel of five idea buttons, an always-open pair of
 * settings, and a footer offering three other ways to leave — four regions
 * competing on a screen with one job. Everything that is not the box is now
 * either folded away behind a control that names its own state, or gone
 * because the header already carries it.
 */
import AiGenerationOverlay from '~/components/pages/forms/create/AiGenerationOverlay.vue'
import AiAttachmentTray from '~/components/pages/forms/create/AiAttachmentTray.vue'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'
import CreateOnboardingVideo from '~/components/pages/forms/create/CreateOnboardingVideo.vue'
import AiStyleSwitch from '~/components/pages/forms/create/AiStyleSwitch.vue'
import AiFreeLimitsNotice from '~/components/pages/forms/create/AiFreeLimitsNotice.vue'
import SegmentedControl from '~/components/global/SegmentedControl.vue'
import { fieldDir, isolate } from '~/lib/bidi'
import { useAiGenerationJob } from '~/composables/forms/useAiGenerationJob'
import { useAiModePreference } from '~/composables/forms/useAiModePreference'
import { useAiPromptLimits } from '~/composables/forms/useAiPromptLimits'
import { contractQuotaRefusal, useAiQuota } from '~/composables/forms/useAiQuota'
import { useAiQuotaText } from '~/composables/forms/useAiQuotaText'
import { useAiAttachments } from '~/composables/forms/useAiAttachments'
import { DEFAULT_PRESENTATION_STYLE, isPresentationStyle } from '~/lib/forms/create-style'
import { detectPresentationIntent } from '~/lib/forms/presentation-intent'
import { handlePlanLimitError, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import {
  forgetAiGeneration,
  markAiGenerationDelivered,
  readAiGeneration,
  rememberAiGeneration,
} from '~/lib/forms/ai-generation-resume'

const emit = defineEmits(['cancel', 'generated', 'start-blank', 'choose-another', 'pending-documents-consumed'])
const props = defineProps({
  /**
   * Files chosen on the start screen ("I have an existing form"). They are
   * attached as soon as the composer can take them, and the form is built
   * from them the moment they have uploaded: the author already said what
   * they want by choosing the file, and a second button to press would read
   * as the upload not having worked.
   */
  pendingDocuments: { type: Array, default: () => [] },
})
const prompt = defineModel('prompt', { type: String, default: '' })
/**
 * The files already uploaded for this request.
 *
 * Held by the page rather than here so that stepping back to the chooser and
 * returning does not silently drop three scans the author waited for. They are
 * already on the server; only the list of what is up there travels.
 */
const attachedFiles = defineModel('attachedFiles', { type: Array, default: () => [] })
/**
 * The style the author picked on the switch for this draft, or null. Held by
 * the page beside the prompt, in memory only, so stepping back to the chooser
 * does not undo a choice; the next form starts on the default again.
 */
const styleChoice = defineModel('styleChoice', { type: String, default: null })

// Brief completed-state feedback before opening the editor.
const GENERATION_HANDOFF_DELAY_MS = 900
let handoffTimeoutId = null
let generationVersion = 0

const { t } = useI18n()
const route = useRoute()
const { isRtl } = useAppDirection()
const generation = useAiGenerationJob()
const { AI_PROMPT_MAX_LENGTH, overBy, isNearLimit } = useAiPromptLimits()
const {
  getInitialMode,
  rememberMode: persistMode,
  AI_MODE_INTERACTIVE,
  AI_MODE_AUTOMATIC,
} = useAiModePreference()
const {
  current: currentWorkspace,
  isLoading: isWorkspaceLoading,
  refetch: retryWorkspace,
} = useCurrentWorkspace()
// Free cannot take uploads; an install with pricing off reports every feature on.
const showFreeLimits = computed(() => currentWorkspace.value?.plan_tier === 'free'
  && currentWorkspace.value?.features?.file_upload === false)
// Inside an organisation's workspace the counter is the organisation's pool.
const {
  quota,
  limits: aiLimits,
  remaining,
  isContract,
  isExhausted,
  refresh: refreshQuota,
} = useAiQuota({ workspaceId: () => currentWorkspace.value?.id ?? null })
const {
  isContract: isContractQuota,
  hasFigure: hasQuotaFigure,
  remainingSentence: quotaSentence,
  exhaustedTitle: quotaExhaustedTitle,
  exhaustedBody: quotaExhaustedBody,
  canUpgrade: canUpgradeQuota,
} = useAiQuotaText({ quota, remaining, isContract })
const { logEvent } = useAmplitude()
let hasMounted = false
let initialized = false
let wantsInitialFocus = false

const promptField = ref(null)
const replacedPrompt = ref(null)
const onboardingVideo = ref(null)
const settingsOpen = ref(false)
const fileInput = ref(null)
const cameraInput = ref(null)
const isDraggingDocument = ref(false)
const attachments = useAiAttachments({
  initial: attachedFiles.value,
  workspaceId: () => currentWorkspace.value?.id ?? null,
})
const attachmentRefusal = ref(null)
// A camera worth opening directly. On a desktop the OS picker is the only
// sensible source, and a capture button there opens a webcam nobody is holding
// a form up to.
const canCaptureDocument = computed(() => {
  if (!import.meta.client) return false
  return window.matchMedia?.('(pointer: coarse)')?.matches ?? false
})
const generationError = ref('')
// `ai_unavailable` | `ai_busy` | `generation_failed`, from the server.
const generationFailure = ref(null)
const KNOWN_FAILURES = ['ai_unavailable', 'ai_busy', 'generation_failed']
const STALE_RESUME_ERRORS = new Set(['generation_unavailable', 'generation_already_saved'])
const failureReassurance = computed(() => [
  attachments.items.value.length ? t('forms.create.ai.failure.kept_files') : null,
  // A metered plan: every failure is refunded, or was never charged.
  quota.value ? t('forms.create.ai.failure.not_charged') : null,
].filter(Boolean).join(' '))
/**
 * How respondents will see the form: רציף unless this author, for this form,
 * says otherwise. Nothing is remembered between forms; see `create-style.js`.
 *
 * `styleSource` is why it holds its value. `default` and `detected` follow the
 * description as it is written; `manual` (the author chose on the switch) and
 * `restored` (a run picked back up after a reload) are left alone, because a
 * choice someone made must not be undone by the next word they type.
 */
const selectedStyle = ref(isPresentationStyle(styleChoice.value) ? styleChoice.value : DEFAULT_PRESENTATION_STYLE)
const styleSource = ref(isPresentationStyle(styleChoice.value) ? 'manual' : 'default')
const selectedMode = ref(getInitialMode())
const selectedModeLabel = computed(() => t(`forms.create.ai.mode.${selectedMode.value}_label`))
const generationCompleted = ref(false)
// Frozen at submit, not read live: the list is emptied the moment a form comes
// back, and a narration that lost its reading step halfway through the wait
// would renumber itself under the reader.
const generatingAttachmentCount = ref(0)
const isHandingOff = ref(false)
// A run this tab started before a reload, a discarded tab or a trip elsewhere
// in the app, picked back up rather than lost. See `ai-generation-resume.js`.
const resumedRun = ref(false)
const resumedElapsedSeconds = ref(0)
/**
 * Held for the whole request, from submit until this component has decided
 * what the result means.
 *
 * Without it the overlay flickered shut and back open on every successful
 * generation. The job marks itself `completed` in one link of its promise
 * chain, which drops `isRunning` and queues a Vue flush *immediately*; the
 * handler here that sets `isHandingOff` is several microtasks further down the
 * same chain, so the flush ran first. The overlay left, reset its elapsed
 * timer, released the scroll lock — and then re-entered a moment later, which
 * on a teleported transition mid-flight is also where the editor hand-off
 * could tear down a node Vue was still animating. One flag spanning the gap
 * removes the gap.
 */
const awaitingResult = ref(false)

const backIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'))
const canUseAi = computed(() => Boolean(currentWorkspace.value?.features?.ai_generation))
const isGenerating = computed(() => generation.isRunning.value)
const isOverlayOpen = computed(() => awaitingResult.value || isGenerating.value || isHandingOff.value)
const promptLength = computed(() => prompt.value.length)
const promptOverBy = computed(() => overBy(prompt.value))
const isPromptOverLimit = computed(() => promptOverBy.value > 0)
const isPromptNearLimit = computed(() => isNearLimit(prompt.value))
/**
 * Enough to build from.
 *
 * A file on its own counts. Someone who photographs a paper form and presses
 * generate has said what they want as clearly as a sentence would, and asking
 * them to also describe the thing they just handed us reads as the upload not
 * having worked.
 */
const hasPrompt = computed(() => (
  (Boolean(prompt.value.trim()) || attachments.ready.value.length > 0) && !isPromptOverLimit.value
))
// Never mid-upload: the request would name files the server has not finished
// receiving, and the generation would build from whichever ones happened to
// land first.
const canSubmit = computed(() => hasPrompt.value && !isOverlayOpen.value && !attachments.isUploading.value)
const requiresUpgrade = computed(() => isExhausted.value)

/**
 * The heading moves with the panel underneath it.
 *
 * "What does the form need to collect?" is the question the box answers, and
 * it was asked over all three panels - including the one that says AI is not
 * available on this account, where it was a question with nowhere to type the
 * answer, sitting above a subtitle that already replied about templates.
 */
const headline = computed(() => (
  currentWorkspace.value && !canUseAi.value
    ? t('forms.create.ai.composer.locked_headline')
    : t('forms.create.ai.composer.title')
))

const subtitle = computed(() => {
  if (!currentWorkspace.value) {
    return t(isWorkspaceLoading.value ? 'common.loading' : 'dashboard.workspace.load_error_body')
  }
  if (!canUseAi.value) return t('forms.create.ai.composer.locked_subtitle')
  return t('forms.create.ai.composer.subtitle')
})

const isAppleDevice = computed(() => {
  if (!import.meta.client) return false
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '')
})
const submitShortcut = computed(() => (isAppleDevice.value ? '⌘ + Enter' : 'Ctrl + Enter'))

/**
 * Three, deliberately.
 *
 * There were five, rendered as outlined pills under an outlined field, and
 * every one of them was a bare noun — "lead capture", "event registration" —
 * which is the label of a button that *makes* the thing, not of a sentence
 * that describes it. So the row read as five competing ways to start, next to
 * the one box that is the actual way to start. Three covers the common cases,
 * and each now names the artifact ("a contact form") rather than the errand.
 */
const ideas = computed(() => ['contact', 'registration', 'feedback'].map(key => ({
  key,
  label: t(`forms.create.ai.composer.ideas.${key}.label`),
  prompt: t(`forms.create.ai.composer.ideas.${key}.prompt`),
})))

const lockedBenefits = computed(() => [
  t('forms.create.ai.composer.locked_benefit_draft'),
  t('forms.create.ai.composer.locked_benefit_fields'),
  t('forms.create.ai.composer.locked_benefit_hebrew'),
  t('forms.create.ai.composer.locked_benefit_editable'),
])

/**
 * The author chose on the switch. From here the description no longer moves
 * it, in either direction.
 */
function chooseStyle(style) {
  const overrodeDetection = styleSource.value === 'detected'
  selectedStyle.value = style
  styleSource.value = 'manual'
  styleChoice.value = style
  logEvent('ai_composer_style_selected', { style, overrode_detection: overrodeDetection })
}

/**
 * The description asked for one question at a time ("שאלה אחת בכל פעם",
 * "Typeform-style"), so the switch moves and says why. Deleting the phrase
 * moves it back. See `presentation-intent.js` for what counts and what
 * deliberately does not.
 */
watch(prompt, (text) => {
  if (styleSource.value === 'manual' || styleSource.value === 'restored') return
  const intent = detectPresentationIntent(text)
  if (intent) {
    if (styleSource.value === 'detected') return
    selectedStyle.value = intent.style
    styleSource.value = 'detected'
    if (import.meta.client) logEvent('ai_composer_style_detected', { style: intent.style })
    return
  }
  if (styleSource.value === 'detected') {
    selectedStyle.value = DEFAULT_PRESENTATION_STYLE
    styleSource.value = 'default'
  }
}, { immediate: true })

/** What the server is told about who chose the style. */
function styleSourceForRequest() {
  if (styleSource.value === 'manual') return 'author'
  if (styleSource.value === 'detected') return 'detected'
  return 'default'
}

/** The mode options, with the default named on the option itself. */
const modeOptions = computed(() => [
  {
    value: AI_MODE_INTERACTIVE,
    label: t('forms.create.ai.mode.interactive_label'),
    icon: 'i-heroicons-chat-bubble-left-right',
  },
  {
    value: AI_MODE_AUTOMATIC,
    label: t('forms.create.ai.mode.automatic_label'),
    icon: 'i-heroicons-bolt',
  },
])

/**
 * Written back only on an explicit click, never on generate. A mode recorded
 * because it happened to be selected is indistinguishable from one that was
 * chosen, and the filling-experience preference had to be version-reset once
 * already for exactly that reason.
 */
function rememberMode(mode) {
  persistMode(mode)
  logEvent('ai_composer_mode_selected', { mode })
}

function focusPrompt({ auto = false } = {}) {
  nextTick(() => {
    const field = promptField.value
    if (!field) return

    if (auto && !mayClaimFocus(field)) return

    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  })
}

/**
 * Whether the composer is still entitled to put the caret in the box by itself.
 *
 * An automatic focus is a guess about what someone wants next, and the guess
 * expires the moment they do something. Two ways it goes wrong:
 *
 * On a phone, focusing a textarea opens the keyboard, which covers half the
 * screen — including the idea chips and the attach control someone may have
 * come here to use. Offering to type is not the same as demanding it.
 *
 * And entitlement, the workspace, and the plan all resolve on their own
 * schedule, so this can fire a second or two after the page looked finished.
 * By then the reader may already be somewhere else, and hydration completing is
 * not a reason to take the keyboard away from them.
 */
function mayClaimFocus(field) {
  if (import.meta.client && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches) {
    return false
  }

  const active = document.activeElement
  return !active || active === field || active === document.body || active === document.documentElement
}

function applyIdea(idea) {
  if (prompt.value.trim() && prompt.value !== idea.prompt && replacedPrompt.value === null) {
    replacedPrompt.value = prompt.value
  }
  prompt.value = idea.prompt
  generationError.value = ''
  generationFailure.value = null
  logEvent('ai_composer_idea_used', { idea: idea.key })
  focusPrompt()
}

function restorePrompt() {
  prompt.value = replacedPrompt.value ?? prompt.value
  replacedPrompt.value = null
  generationError.value = ''
  generationFailure.value = null
  focusPrompt()
}

/**
 * Files chosen from the picker or the camera.
 *
 * The input is cleared afterwards so choosing the same file twice in a row
 * still fires `change` - without it, removing a file by mistake and picking it
 * again does nothing, which reads as the picker being broken.
 */
function pickFiles(event) {
  addFiles(event.target?.files)
  event.target.value = ''
}

function addFiles(files) {
  const list = Array.from(files || [])
  if (!list.length) return
  attachmentRefusal.value = attachments.add(list)
  generationError.value = ''
  generationFailure.value = null
  logEvent('ai_composer_attachments_added', { count: list.length })
}

function removeAttachment(localId) {
  attachments.remove(localId)
  // The refusal named a ceiling that has just moved. Leaving it up would tell
  // someone who made room that there is none.
  attachmentRefusal.value = null
}

/**
 * A file dropped on the composer itself.
 *
 * The drop target is the box they were going to type in, which is the surface
 * people actually aim at - there is no separate upload panel to hit.
 */
function dropDocument(event) {
  isDraggingDocument.value = false
  addFiles(event.dataTransfer?.files)
}

// Files only. Dragging a selection out of the description is not an upload,
// and lighting the whole composer up for it says the opposite.
function onDragOverComposer(event) {
  if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return
  isDraggingDocument.value = true
}

// `dragleave` also fires on every boundary *inside* the composer, so left
// alone the highlight strobes as the pointer crosses the textarea. Only a
// departure that lands outside the form is a departure.
function onDragLeaveComposer(event) {
  if (event.currentTarget.contains(event.relatedTarget)) return
  isDraggingDocument.value = false
}

function handlePromptKeydown(event) {
  if (event.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  generate()
}

function startBlank() {
  emit('start-blank', { presentationStyle: selectedStyle.value })
}

function retryAfterFailure() {
  generationFailure.value = null
  generate()
}


/**
 * Carry an idea written elsewhere into the box.
 *
 * Entry points outside this screen ("did not find a template? describe it")
 * collect a sentence before the user ever gets here. Passing it as `?prompt=`
 * means the reader arrives at a filled-in composer instead of an empty one that
 * silently discarded what they just typed.
 */
/** The prompt a link brought with it (`?prompt=`), trimmed; empty when none. */
function linkedPrompt() {
  const seeded = route.query?.prompt
  const raw = Array.isArray(seeded) ? seeded[0] : seeded
  return typeof raw === 'string' ? raw.trim() : ''
}

function seedPromptFromQuery() {
  if (prompt.value.trim()) return

  const trimmed = linkedPrompt()
  if (!trimmed) return

  prompt.value = trimmed
  logEvent('ai_composer_prompt_seeded', { length: trimmed.length })
}

function requestUpgrade() {
  // An organisation's pool is extended by a pack from Formy, not a plan.
  if (isContractQuota.value) {
    openPlanLimitUpgrade(contractQuotaRefusal(quota.value))
    return
  }
  logEvent('ai_composer_upgrade_requested')
  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'ai_generations',
    target_plan: quota.value?.target_plan,
  })
}

function openPlanDetails() {
  useAppModals().openUserSettings('billing')
}

/**
 * Gives up the staged files once the server has taken the job.
 *
 * They are spent at acceptance: the worker deletes them once it has answered,
 * and cancelling is a client-side act with no server half, so a cancelled job
 * still runs and still uses them. Left in the tray they keep showing scans
 * whose ids now point at nothing, and the next Generate would quietly build a
 * form from the prompt alone and charge for it. A job that failed hands them
 * back and says so, which is the one case the caller skips this for.
 */
function reclaimSpentAttachments(reason) {
  if (!generation.wasAccepted.value) return
  const hadFiles = attachments.items.value.length > 0
  attachments.clear()
  // Files vanishing with no explanation is worse than whatever took them.
  // Said once, above the empty list, where they were.
  attachmentRefusal.value = hadFiles ? { key: reason } : null
}

function cancelGeneration() {
  if (isHandingOff.value) return
  // Before the version bump, because that bump is what stops the rejection
  // `cancel()` raises from reaching the `.catch` below — which is where every
  // other spent-attachment path is reclaimed.
  reclaimSpentAttachments('cleared_after_cancel')
  generationVersion += 1
  if (handoffTimeoutId) {
    clearTimeout(handoffTimeoutId)
    handoffTimeoutId = null
  }
  generation.cancel()
  // Stopped on purpose: a reload must not bring back what was just abandoned.
  forgetAiGeneration()
  isHandingOff.value = false
  awaitingResult.value = false
  generationCompleted.value = false
  resumedRun.value = false
  generationError.value = ''
  generationFailure.value = null
  logEvent('ai_composer_generation_cancelled')
  focusPrompt()
}

function generate() {
  if (!canUseAi.value || isOverlayOpen.value) return

  // Files still in flight. Generating now would build from whichever ones had
  // landed, so say what the wait is for rather than refusing in silence.
  if (attachments.isUploading.value) {
    generationError.value = t('forms.create.ai.attachments.wait')
    return
  }

  // Nothing to build from. Reached by keyboard shortcut rather than by the
  // button, which is disabled — and a shortcut that answers with silence reads
  // as the page having broken. Say what is missing, next to the box it is
  // missing from, and put the caret there.
  if (!hasPrompt.value) {
    if (!isPromptOverLimit.value) generationError.value = t('forms.create.ai.composer.prompt_required')
    focusPrompt()
    return
  }
  // Known to be out. Ask for the upgrade rather than spending a round trip on a
  // request the server will refuse, which would land as an error toast and read
  // as a fault rather than a limit.
  if (requiresUpgrade.value) {
    requestUpgrade()
    return
  }

  generationError.value = ''
  generationFailure.value = null
  generationCompleted.value = false
  resumedRun.value = false
  resumedElapsedSeconds.value = 0
  awaitingResult.value = true
  const version = ++generationVersion
  // Mutable: the server can settle on a different style than the one sent
  // (see `onAccepted`), and the editor must open in the one it built.
  const run = { version, presentationStyle: selectedStyle.value, mode: selectedMode.value }
  const presentationStyleSource = styleSourceForRequest()
  const attachmentIds = attachments.ids.value
  const submittedPrompt = prompt.value
  const workspaceId = currentWorkspace.value?.id ?? null
  generatingAttachmentCount.value = attachmentIds.length
  logEvent('ai_composer_generation_started', {
    prompt_length: promptLength.value,
    attachments: attachmentIds.length,
    presentation_style: run.presentationStyle,
    style_source: presentationStyleSource,
  })

  followGeneration(generation.start({
    prompt: submittedPrompt,
    presentationStyle: run.presentationStyle,
    presentationStyleSource,
    attachmentIds,
    // The organisation's pool is charged when a contract covers this workspace.
    ...(workspaceId != null ? { workspaceId } : {}),
    // Charged and running from here on, whatever happens to this page.
    onAccepted: ({ completionId, presentationStyle: acceptedStyle }) => {
      // Nobody chose on the switch and the server read the description as
      // asking for one question at a time. Show what it is building.
      if (acceptedStyle && acceptedStyle !== run.presentationStyle && version === generationVersion) {
        run.presentationStyle = acceptedStyle
        selectedStyle.value = acceptedStyle
        styleSource.value = 'detected'
      }
      rememberAiGeneration({
        completionId,
        workspaceId,
        prompt: submittedPrompt,
        linkedPrompt: linkedPrompt(),
        presentationStyle: acceptedStyle || run.presentationStyle,
        mode: run.mode,
        attachmentCount: attachmentIds.length,
      })
    },
    // Cancelled before the server answered, and it took the job anyway: the
    // files it was sent are spent, so they leave the tray.
    onAcceptedAfterCancel: ({ attachmentIds: spent }) => forgetSpentAttachments(spent),
  }), run)
}

function forgetSpentAttachments(spentIds) {
  const spent = new Set(spentIds || [])
  const gone = attachments.items.value.filter(item => item.id && spent.has(item.id))
  if (!gone.length) return
  for (const item of gone) attachments.remove(item.localId)
  attachmentRefusal.value = { key: 'cleared_after_cancel' }
}

/**
 * Pick up the generation this tab started before the page went away.
 *
 * The server kept building through the reload and has already charged for it,
 * so the overlay comes straight back with the clock where it was and a line
 * saying this is the same request. A newer intent wins: a file chosen on the
 * start screen, or a link carrying a different prompt, is what was asked for
 * now, and replaying an older run over it would be answering the wrong
 * question.
 */
function resumeInterruptedGeneration() {
  const record = readAiGeneration({ workspaceId: currentWorkspace.value?.id })
  if (!record) return false

  const linked = linkedPrompt()
  const sameLink = linked === record.prompt.trim()
    || (typeof record.linked_prompt === 'string' && linked === record.linked_prompt)
  if (props.pendingDocuments?.length || (linked && !sameLink)) {
    forgetAiGeneration()
    return false
  }

  const version = ++generationVersion
  const presentationStyle = record.presentation_style
  const mode = record.mode
  // The run's own style, not whatever the restored words would detect: it is
  // what the server is building, and set first so the prompt watcher leaves
  // it alone.
  styleSource.value = 'restored'
  selectedStyle.value = presentationStyle
  // What was asked, back in the box: if the run fails, trying again should
  // not mean writing it out a second time.
  if (!prompt.value.trim() && record.prompt) prompt.value = record.prompt
  selectedMode.value = mode
  generatingAttachmentCount.value = record.attachment_count
  resumedElapsedSeconds.value = Math.max(0, Math.floor((Date.now() - record.accepted_at) / 1000))
  resumedRun.value = true
  generationError.value = ''
  generationFailure.value = null
  generationCompleted.value = false
  awaitingResult.value = true
  logEvent('ai_composer_generation_resumed', {
    completion_id: record.completion_id,
    elapsed_seconds: resumedElapsedSeconds.value,
  })

  followGeneration(generation.resume({
    completionId: record.completion_id,
    acceptedAt: record.accepted_at,
  }), { version, presentationStyle, mode, resumed: true })
  return true
}

/**
 * What the composer does with a run's outcome, whether it was started here or
 * picked back up after a reload.
 */
function followGeneration(run, context) {
  const { version, resumed = false } = context
  run
    .then((result) => {
      // A cancelled request can settle after its replacement, or after unmount.
      // A newer run owns the overlay flags in that case; only the current one
      // may clear them.
      if (version !== generationVersion) return
      if (!result) {
        awaitingResult.value = false
        return
      }
      const { structure, completionId } = result
      logEvent('ai_composer_generation_completed', { completion_id: completionId })
      // Spent: the server deletes staged files once the job that read them
      // finishes, so the ids held here now point at nothing. Clearing them
      // keeps a second generation from naming files that are gone.
      attachments.clear()
      isHandingOff.value = true
      generationCompleted.value = true
      handoffTimeoutId = setTimeout(() => {
        handoffTimeoutId = null
        if (version !== generationVersion) return
        // Kept until the form reaches the editor, which the page decides: a
        // review in between holds the result in memory only.
        markAiGenerationDelivered(completionId)
        emit('generated', {
          structure,
          completionId,
          presentationStyle: context.presentationStyle,
          mode: context.mode,
        })
        isHandingOff.value = false
        awaitingResult.value = false
        generationCompleted.value = false
        resumedRun.value = false
      }, GENERATION_HANDOFF_DELAY_MS)
    })
    .catch((jobError) => {
      if (version !== generationVersion) return
      isHandingOff.value = false
      awaitingResult.value = false
      generationCompleted.value = false
      resumedRun.value = false
      // A failed job hands its files back to staging and says so; only a job
      // that could not (it was stopped mid-run) has used them up.
      if (!jobError?.data?.attachmentsKept) reclaimSpentAttachments('cleared_after_failure')
      if (jobError?.message === 'generation_cancelled') return
      // Settled for good: there is nothing left on the server to come back for.
      // Except after a timeout, which is only this page giving up: a job that
      // waited in the queue can still finish, and a reload should find it.
      if (jobError?.message !== 'generation_timeout') forgetAiGeneration()
      // Not this person's to resume, or already a form. There is nothing to
      // apologise for and nothing to retry; the composer is simply ready.
      if (resumed && STALE_RESUME_ERRORS.has(jobError?.message)) {
        logEvent('ai_composer_generation_resume_dropped', { reason: jobError.message })
        focusPrompt({ auto: true })
        return
      }
      const failureCode = KNOWN_FAILURES.includes(jobError?.data?.code) ? jobError.data.code : null
      logEvent('ai_composer_generation_failed', {
        reason: jobError?.message === 'generation_timeout' ? 'timeout' : (failureCode || 'generation_failed'),
        status: jobError?.response?.status ?? jobError?.status ?? null,
      })
      if (handlePlanLimitError(jobError)) return
      if (failureCode) {
        generationFailure.value = failureCode
        return
      }
      generationError.value = jobError?.data?.message
        || (jobError?.message === 'generation_timeout'
          ? t('forms.create.ai.composer.timeout_error')
          : t('forms.create.ai.generic_error'))
      focusPrompt()
    })
}

// Armed by a file from the start screen; spent on the first settled upload.
const autoGenerate = ref(false)

function consumePendingDocuments() {
  const files = props.pendingDocuments
  // Left before the quota answered: the page drops the file, nothing uploads.
  if (!hasMounted || !files?.length) return
  emit('pending-documents-consumed')
  addFiles(files)
  // Out of generations: the file stays attached beside the upgrade prompt,
  // and nothing opens by itself.
  autoGenerate.value = !attachmentRefusal.value && !requiresUpgrade.value
  logEvent('ai_composer_document_start', { count: files.length })
}

// Settled means every file either uploaded or failed. All uploaded: build.
// Any failure: stop, and leave the tray to say which file and why.
watch(() => attachments.items.value.map(item => item.status).join(','), () => {
  if (!autoGenerate.value) return
  const items = attachments.items.value
  if (!items.length || items.some(item => item.status === 'uploading')) return
  autoGenerate.value = false
  if (items.every(item => item.status === 'ready')) generate()
})

function initializeComposer() {
  if (!hasMounted || initialized || !currentWorkspace.value) return
  initialized = true
  if (!canUseAi.value) return

  refreshQuota().then(() => {
    attachments.applyLimits(aiLimits.value)
    consumePendingDocuments()
  })
  // The overlay takes focus for a resumed run; the box gets it back if the
  // run turns out to be gone.
  if (resumeInterruptedGeneration()) return
  seedPromptFromQuery()

  wantsInitialFocus = true
  if (promptField.value) claimInitialFocus()
}

/**
 * Focus the box when the box actually exists.
 *
 * The textarea is not guaranteed to be mounted when this component is: which
 * of the three panels renders — loading, plan-locked, or the form — is decided
 * by an entitlement answer that arrives over the network. Waiting on the ref
 * rather than on a timer means the caret lands the moment there is somewhere
 * real for it to land, and never lands twice.
 */
function claimInitialFocus() {
  if (!wantsInitialFocus) return
  wantsInitialFocus = false
  focusPrompt({ auto: true })
}

watch(attachments.items, (items) => {
  attachedFiles.value = items
    .filter(item => item.status === 'ready')
    .map(({ id, name, size, mimeType }) => ({ id, name, size, mimeType }))
}, { deep: true })

watch(promptField, (field) => {
  if (field) claimInitialFocus()
})

/**
 * The box grows with what is written in it, between its own floor and ceiling.
 *
 * It was hand-resizable, which put a drag grip in the corner of the one
 * control the page exists for — an affordance offering 144px of manual labour
 * for something the browser can do on its own, and in RTL a stray artifact in
 * the bottom-left of the hero. Beyond the ceiling the box scrolls.
 */
function fitPromptField() {
  const field = promptField.value
  if (!field) return

  field.style.height = 'auto'
  field.style.height = `${field.scrollHeight}px`
}

// Idea chips, a restored draft and a cleared prompt all write the value
// without an input event, so the height follows the value rather than the
// typing.
watch(prompt, () => nextTick(fitPromptField))

watch(currentWorkspace, initializeComposer)

onMounted(() => {
  // Registration caches the user before the workspace request finishes, so
  // pending entitlement must not be mistaken for a locked plan.
  hasMounted = true
  initializeComposer()
  fitPromptField()
})

onBeforeUnmount(() => {
  hasMounted = false
  wantsInitialFocus = false
  generationVersion += 1
  if (handoffTimeoutId) {
    clearTimeout(handoffTimeoutId)
    handoffTimeoutId = null
  }
})
</script>

<style scoped>
.ai-composer {
  --composer-gutter: 1.25rem;
  color-scheme: light;
  touch-action: manipulation;
}

/* Light from above, in the overlay's own brand and cyan, so the step from
   this page into the generation screen reads as the same room dimming rather
   than a different product. Faint enough to stay behind the text. */
.ai-composer::before {
  content: "";
  position: absolute;
  inset: 0 0 auto;
  height: min(44rem, 100dvh);
  pointer-events: none;
  background:
    radial-gradient(58% 52% at 50% -6%, rgb(37 99 235 / 0.11), transparent 72%),
    radial-gradient(30% 36% at 80% 4%, rgb(6 182 212 / 0.09), transparent 70%),
    radial-gradient(28% 32% at 18% 10%, rgb(99 102 241 / 0.07), transparent 70%);
}

@media (min-width: 640px) {
  .ai-composer {
    --composer-gutter: 1.5rem;
  }
}

.ai-composer__header {
  background: rgb(255 255 255 / 0.78);
  backdrop-filter: saturate(1.4) blur(12px);
  -webkit-backdrop-filter: saturate(1.4) blur(12px);
  padding-top: env(safe-area-inset-top);
}

.ai-composer__header-inner,
.ai-composer__stage {
  padding-left: max(var(--composer-gutter), env(safe-area-inset-left));
  padding-right: max(var(--composer-gutter), env(safe-area-inset-right));
}

/* The hand-off into the generation overlay: the page recedes a step as the
   overlay arrives over it, instead of being cut away. */
.ai-composer__stage {
  transform-origin: 50% 30%;
  transition:
    transform 520ms var(--ease-out),
    opacity 520ms var(--ease-out),
    filter 520ms var(--ease-out);
}

.ai-composer__stage.is-launching {
  transform: scale(0.985);
  opacity: 0.5;
  filter: blur(3px);
}

.ai-composer__workspace {
  display: grid;
  gap: 1.25rem;
}

/* ---------------------------------------------------------------------------
   The composer.

   Everything below exists to make one box read as the thing the page is for.
   The previous build nested a bordered field inside a bordered card inside a
   bordered section: three rectangles deep before the caret, which is the shape
   of an admin form and the reason this screen felt like configuration rather
   than conversation. There is now a single shell, and the controls live on its
   floor.
   --------------------------------------------------------------------------- */

/* Short states — an empty composer is barely a third of a desktop viewport —
 * float toward the middle instead of hanging off the header with a screen of
 * dead space beneath them. The spacers only claim room that is actually free:
 * once the tray, the settings panel and an error are all open they collapse to
 * zero, so a tall composer stays anchored under the header and scrolls from its
 * first line rather than overflowing past the top of the page. */
.ai-composer__stage {
  display: flex;
  flex-direction: column;
}

.ai-composer__stage::before,
.ai-composer__stage::after {
  content: "";
  flex: 0 1 auto;
  min-height: 0;
}

@media (min-height: 720px) {
  .ai-composer__stage::before {
    flex: 0.85 1 0;
  }

  .ai-composer__stage::after {
    flex: 1.15 1 0;
  }
}

.ai-composer__form {
  display: grid;
  gap: 0.875rem;
}

.ai-composer__shell {
  display: flex;
  flex-direction: column;
  border-radius: 1.5rem;
  border: 1px solid var(--color-ink-200, #dcdce4);
  background: #fff;
  padding: 0.5rem 0.5rem 0.5rem;
  /* Two shadows, not one: a tight contact shadow so the shell sits on the page
     rather than floating above it, and a wide soft one for the lift. A single
     large blur reads as a drop-shadow preset. */
  box-shadow:
    0 1px 2px rgb(15 23 42 / 0.04),
    0 12px 28px -18px rgb(15 23 42 / 0.28);
  transition:
    border-color 160ms var(--ease-out),
    box-shadow 160ms var(--ease-out);
}

/* The ring belongs to the shell, because the field inside it has no edge of
   its own to carry one. Only for the field: the buttons and the style switch
   on its floor draw their own rings, and lighting the whole box for them made
   it unclear which control had the keyboard. */
.ai-composer__shell:has(.ai-composer__field:focus) {
  border-color: var(--color-brand-400, #4b91ff);
  box-shadow:
    0 0 0 3px var(--color-brand-100, #dbe9ff),
    0 1px 2px rgb(15 23 42 / 0.04),
    0 16px 32px -20px rgb(15 23 42 / 0.3);
}

.ai-composer__shell.is-dropping {
  border-color: var(--color-brand-500, #2563eb);
  box-shadow:
    0 0 0 3px var(--color-brand-100, #dbe9ff),
    0 16px 32px -20px rgb(15 23 42 / 0.3);
}

.ai-composer__shell.is-invalid,
.ai-composer__shell.is-invalid:has(.ai-composer__field:focus) {
  border-color: var(--color-red-400, #f87171);
  box-shadow:
    0 0 0 3px rgb(248 113 113 / 0.18),
    0 12px 28px -20px rgb(15 23 42 / 0.28);
}

/* No border, no background, no ring of its own — the shell already carries
   all three, and a field that draws its own would be the box-in-a-box again. */
.ai-composer__field {
  display: block;
  width: 100%;
  min-height: 3.25rem;
  max-height: 18rem;
  overflow-y: auto;
  /* The base layer dresses every textarea as its own field — a radius, a
   * hairline, a resting shadow and a 4px focus ring. Inside the shell that
   * renders as a box drawn inside a box, so every one of those is cancelled
   * here; the shell owns the border and the focus ring for the whole control. */
  border: 0;
  border-radius: 0;
  box-shadow: none;
  background: transparent;
  padding: 0.625rem 0.75rem 0.25rem;
  font-size: 1rem;
  line-height: 1.75;
  color: var(--color-ink-900, #16161d);
}

@media (min-width: 640px) {
  .ai-composer__field {
    min-height: 5.5rem;
    padding: 0.75rem 0.875rem 0.25rem;
  }
}

.ai-composer__field::placeholder {
  color: var(--color-ink-400, #8c8ca0);
}

.ai-composer__field:focus {
  outline: none;
  box-shadow: none;
  background: transparent;
}

.ai-composer__tray {
  margin-block: 0.25rem 0.125rem;
  padding-inline: 0.25rem;
}

.ai-composer__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding-top: 0.25rem;
}

.ai-composer__tools,
.ai-composer__actions {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.25rem;
}

.ai-composer__actions {
  flex-shrink: 0;
  gap: 0.5rem;
}

/* 40px targets on a 44px row. Icon-only: the label was "attach a document",
   which at this size is a sentence competing with the sentence the author is
   trying to write. The name survives on `aria-label` and `title`. */
.ai-composer__tool {
  display: inline-flex;
  height: 2.25rem;
  width: 2.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: var(--color-ink-500, #68687c);
  transition:
    color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.ai-composer__tool:hover:not(:disabled) {
  color: var(--color-brand-700, #1d3fa6);
  background: var(--color-brand-50, #ecf5ff);
}

.ai-composer__tool:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

/* At the cap. Still readable, and still there: removing the control would make
   a ceiling look like a missing feature. */
.ai-composer__tool:disabled {
  cursor: not-allowed;
  opacity: 0.4;
}

.ai-composer__send {
  display: inline-flex;
  height: 2.25rem;
  width: 2.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--color-brand-600, #2563eb);
  color: #fff;
  transition:
    background-color 150ms var(--ease-out),
    transform 150ms var(--ease-out),
    opacity 150ms var(--ease-out);
}

.ai-composer__send:hover:not(:disabled) {
  background: var(--color-brand-700, #1d3fa6);
}

.ai-composer__send:active:not(:disabled) {
  transform: scale(0.94);
}

.ai-composer__send:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

/* Nothing written yet. Grey rather than hidden, so the end of the task is
   visible from the start and the shell keeps its shape as you type. */
.ai-composer__send:disabled {
  cursor: not-allowed;
  /* Still plainly a button, just an inert one. Dropped to the shell's own tint
   * it stopped reading as a control at all, and a send affordance that
   * disappears when the box is empty teaches people there is nothing to press. */
  background: var(--color-ink-200, #dcdce4);
  color: var(--color-ink-500, #68687c);
}

/* The shell's floor: the filling experience, under a hairline, on a tint a
   step down from the writing surface. It bleeds to the shell's edges so the
   box reads as one object with a base rather than a box with a row in it. */
.ai-composer__style {
  margin: 0.5rem -0.5rem -0.5rem;
  border-top: 1px solid var(--color-ink-100, #ededf2);
  border-radius: 0 0 calc(1.5rem - 1px) calc(1.5rem - 1px);
  background: var(--color-ink-50, #f6f6f9);
  padding: 0.75rem 0.875rem 0.875rem;
}

@media (min-width: 640px) {
  .ai-composer__style {
    padding-inline: 1.125rem;
  }
}

.ai-composer__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.125rem 1rem;
  padding-inline: 0.25rem;
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-ink-600, #52526a);
}

/* Each line owns its own edge. Wrapped, the hint and the shortcut/quota pair
   land on separate flex lines, and a line holding one item must still read as
   starting where every other row on this page starts. */
.ai-composer__meta > * {
  text-align: start;
}

.ai-composer__meta-end {
  display: flex;
  align-items: baseline;
  gap: 0;
}

.ai-composer__video {
  border-radius: var(--radius-md, 8px);
  color: var(--color-ink-600, #52526a);
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: var(--color-ink-300, #c4c4d0);
  text-underline-offset: 3px;
  transition: color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.ai-composer__video:hover {
  color: var(--color-ink-900, #15151c);
  text-decoration-color: currentColor;
}

.ai-composer__video:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

.ai-composer__ideas {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 0.75rem;
  padding-inline: 0.25rem;
}

.ai-composer__ideas-label {
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.25rem;
  color: var(--color-ink-600, #52526a);
}

.ai-composer__ideas-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

/* Prompt starters, a tone below the box they fill: a hairline on white rather
   than a filled pill, which on this tinted page read as disabled. */
.ai-composer__idea {
  display: inline-flex;
  min-height: 2rem;
  align-items: center;
  border-radius: 999px;
  border: 1px solid var(--color-ink-200, #dcdce4);
  background: rgb(255 255 255 / 0.8);
  padding-inline: 0.75rem;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-700, #3f3f50);
  transition:
    color 150ms var(--ease-out),
    border-color 150ms var(--ease-out),
    background-color 150ms var(--ease-out);
}

.ai-composer__idea:hover {
  border-color: var(--color-brand-200, #bfdbfe);
  background: var(--color-brand-50, #ecf5ff);
  color: var(--color-brand-800, #1a3382);
}

@media (pointer: coarse) {
  .ai-composer__idea {
    min-height: 2.5rem;
  }
}

.ai-composer__idea:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

.ai-composer__settings {
  padding-inline: 0.25rem;
}

/* A text control, not a section header with a rule above it. The rule made a
   folded panel look like the start of a second form. */
.ai-composer__settings-toggle {
  display: inline-flex;
  min-height: 2.75rem;
  max-width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: var(--radius-md, 8px);
  padding-inline: 0.5rem;
  font-size: 0.8125rem;
  color: var(--color-ink-600, #52526a);
  transition: color 150ms var(--ease-out);
}

.ai-composer__settings-toggle:hover {
  color: var(--color-ink-900, #16161d);
}

.ai-composer__settings-toggle:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

/* What is currently selected, so the fold never hides a decision. Truncates
   rather than wraps: this is a status, and a two-line status turns a 44px
   control into a 68px one as soon as a style name gets long. */
.ai-composer__settings-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-ink-500, #68687c);
}

.ai-composer__settings-panel {
  margin-top: 0.25rem;
  border-radius: 1rem;
  border: 1px solid var(--color-ink-200, #dcdce4);
  background: #fff;
  padding: 0.875rem 1rem;
}

.ai-composer__reveal {
  animation: ai-composer-reveal 520ms var(--ease-out) both;
  animation-delay: var(--reveal-delay, 0ms);
}

@keyframes ai-composer-reveal {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* `animation-duration: 0.001ms` from tokens.css collapses the motion but not
   the stagger, so a reduced-motion user would still watch blocks appear one by
   one over ~200ms. Zero the delay too. */
@media (prefers-reduced-motion: reduce) {
  .ai-composer__reveal {
    animation-delay: 0ms;
  }

  .ai-composer__stage {
    transition: none;
  }

  .ai-composer__stage.is-launching {
    transform: none;
    filter: none;
  }

  .ai-composer__shell,
  .ai-composer__tool,
  .ai-composer__send,
  .ai-composer__idea,
  .ai-composer__settings-toggle {
    transition: none;
  }
}
</style>
