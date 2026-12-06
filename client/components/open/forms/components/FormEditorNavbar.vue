<template>
  <!--
    Formy MVP: editor top chrome — three-zone Hebrew/RTL header.

    Information architecture (RTL document, source-order = right→left):
      Start zone  (visually rightmost): back · settings
      Center zone:                      title · status badge
      End zone    (visually leftmost):  undo/redo · save state · help · publish CTA

    Layout contract
    ---------------
    * The row NEVER wraps. `flex-nowrap` + `min-w-0` on the centre zone means the
      title truncates instead of pushing a cluster onto a second line. The old
      layout used `flex-wrap` + an absolutely-centred title, which produced a
      158px-tall four-row header at 390px and a title/save-state collision at
      834px.
    * The centre zone is a real `flex-1` track rather than an absolute overlay,
      so the title can never overlap the side clusters at any width.
    * Below `sm` the secondary actions (undo/redo, settings, help) collapse into
      a single overflow menu so the primary path — name the form, publish it —
      keeps its space.
    * A visually-hidden `<h1>` gives the editor page a real level-one heading
      (the title control itself is an `<input>`, which contributes no heading
      text).
  -->
  <div
    class="form-editor-navbar relative w-full border-b border-ink-100 bg-white t-default"
  >
    <h1 class="sr-only">{{ headingText }}</h1>

    <div
      class="relative flex h-12 w-full flex-nowrap items-center gap-x-1 px-2 sm:gap-x-2 sm:px-4 lg:px-6"
    >
      <!-- Start zone (RTL rightmost): back · settings. -->
      <div class="flex shrink-0 items-center gap-x-0.5 sm:gap-x-1">
        <UTooltip
          :text="backTooltip || $t('editor.back')"
          :content="{ side: 'bottom' }"
          arrow
        >
          <button
            v-if="backButton"
            type="button"
            class="group inline-flex h-9 min-w-9 items-center justify-center gap-x-1 rounded-lg px-1.5 text-sm font-medium text-ink-600 t-fast hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 sm:px-2"
            :aria-label="backTooltip || $t('editor.back')"
            @click="$emit('go-back')"
          >
            <Icon
              :name="backIcon"
              class="h-[18px] w-[18px] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:ltr:group-hover:-translate-x-0.5 motion-safe:rtl:group-hover:translate-x-0.5"
            />
            <span class="hidden whitespace-nowrap md:inline">{{ $t('editor.back') }}</span>
          </button>
        </UTooltip>

        <UTooltip
          :text="$t('editor.settings_button')"
          :content="{ side: 'bottom' }"
          arrow
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-cog-6-tooth"
            class="hidden h-9 shrink-0 gap-x-1.5 rounded-lg px-2 text-ink-600 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-50 hover:text-ink-900 sm:inline-flex lg:px-2.5"
            :aria-label="$t('editor.settings_button')"
            @click="openSettingsModal"
          >
            <span class="hidden whitespace-nowrap text-sm font-medium lg:inline">{{ $t('editor.settings_button') }}</span>
          </UButton>
        </UTooltip>

        <!-- The AI assistant sits beside settings rather than in the field
             palette because it edits the *form*, not one field: it adds,
             removes, reconfigures and reorders blocks in one turn. Its home is
             therefore the form-level cluster, next to the other control that
             changes the whole form.

             Hidden for a guest, who has no account for an allowance to be
             metered against — the locked state's only route forward is "upgrade
             your plan", which is not a thing someone without a plan can do.

             Visible at every width, label collapsing to the icon on a phone.
             It used to be `sm:` only, which put the one control that builds a
             form by conversation behind an unlabelled overflow menu on the
             device most owners have on them — and dropped it from the guided
             tour, whose steps are skipped when their anchor is absent. The
             tour carries a step for this button precisely because nobody goes
             looking for it; hiding the anchor cancelled the fix. -->
        <!--
          Logic check. Appears only once the form actually has a rule: a
          permanently visible "check your logic" control is a question mark for
          an owner who has never written one, and the first rule they save is
          exactly the moment the answer becomes useful.

          It sits with settings and the AI assistant because, like them, it acts
          on the whole form rather than on one field.
        -->
        <UTooltip
          v-if="hasLogic"
          :text="$t('editor.logic_overview.button')"
          :content="{ side: 'bottom' }"
          arrow
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-arrows-right-left"
            class="inline-flex h-9 w-9 shrink-0 justify-center gap-x-1.5 rounded-lg px-0 text-ink-600 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-50 hover:text-ink-900 sm:w-auto sm:justify-start sm:px-2 lg:px-2.5"
            data-testid="logic-overview-button"
            :aria-label="$t('editor.logic_overview.button')"
            @click="emit('open-logic-overview')"
          >
            <span class="hidden whitespace-nowrap text-sm font-medium lg:inline">{{ $t('editor.logic_overview.button') }}</span>
          </UButton>
        </UTooltip>

        <UTooltip
          v-if="showAiAssistant"
          :text="$t('editor.ai_chat.button')"
          :content="{ side: 'bottom' }"
          arrow
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-sparkles"
            class="inline-flex h-9 w-9 shrink-0 justify-center gap-x-1.5 rounded-lg px-0 text-brand-600 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-brand-50 hover:text-brand-700 sm:w-auto sm:justify-start sm:px-2 lg:px-2.5"
            data-tour="ai-chat"
            data-testid="ai-chat-button"
            :aria-label="$t('editor.ai_chat.button')"
            @click="emit('open-ai-chat')"
          >
            <span class="hidden whitespace-nowrap text-sm font-medium lg:inline">{{ $t('editor.ai_chat.button') }}</span>
          </UButton>
        </UTooltip>
      </div>

      <!-- Centre zone: title input + status badge.
           A single always-rendered <input> that reads as a heading and is
           editable in place — no state toggle, no layout shift between
           read/edit modes. It auto-sizes to the current text through a hidden
           grid mirror, so it stays optically centred at every text length,
           and truncates rather than overflowing when space runs out. -->
      <div class="flex min-w-0 flex-1 items-center justify-center gap-x-1.5">
        <!--
          The name is the document title and the share preview, not a heading
          on the form. Authors arriving from Google Forms reasonably read it as
          the form's own title and then cannot find where to write one, so the
          control that looks like it says the answer says it.
        -->
        <UTooltip
          :text="$t('editor.title_hint')"
          :content="{ side: 'bottom' }"
          :ui="{ text: 'max-w-xs whitespace-normal text-start' }"
          arrow
        >
          <label
            class="group/title pointer-events-auto relative inline-grid min-w-0 grid-cols-[minmax(0,auto)_auto] items-center gap-1 rounded-lg border border-transparent px-1.5 py-1 t-fast hover:border-ink-200 hover:bg-ink-50 focus-within:border-brand-300 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-200/60"
            for="form-editor-title"
          >
          <!-- Hidden mirror: drives the input's width via grid auto-sizing.
               Whatever the user types appears here too (visibility:hidden)
               so the grid track grows/shrinks to match the text exactly. -->
          <span
            class="form-editor-title-sizer pointer-events-none invisible col-start-1 row-start-1 whitespace-pre px-1 text-[15px] font-semibold tracking-[-0.01em]"
            aria-hidden="true"
          >{{ form.title || titlePlaceholder }}&#8203;</span>
          <input
            id="form-editor-title"
            v-model="form.title"
            :dir="fieldDir(form.title)"
            type="text"
            size="1"
            :placeholder="titlePlaceholder"
            :aria-label="$t('editor.title_aria_label')"
            aria-describedby="form-editor-title-hint"
            class="form-editor-title col-start-1 row-start-1 h-7 w-full min-w-0 appearance-none truncate rounded-sm bg-transparent px-1 text-center text-[15px] font-semibold tracking-[-0.01em] text-ink-900 placeholder:font-normal placeholder:text-ink-400 !border-0 !shadow-none !outline-none !ring-0 focus:!border-0 focus:!shadow-none focus:!outline-none focus:!ring-0"
            @keydown.enter.prevent="onTitleEnter"
          >
          <Icon
            name="heroicons:pencil-square"
            class="pointer-events-none col-start-2 h-3.5 w-3.5 shrink-0 text-ink-300 opacity-0 transition-opacity t-fast group-hover/title:opacity-100 group-focus-within/title:!opacity-0"
            aria-hidden="true"
          />
          </label>
        </UTooltip>
        <!--
          The tooltip is pointer-only: Reka binds a native `focus` handler to
          the trigger, focus does not bubble, and focus lands on the input
          inside. So the same sentence is carried here for anyone arriving by
          keyboard or screen reader, where "what is this field for" is asked
          just as often and answered nowhere else.
        -->
        <span id="form-editor-title-hint" class="sr-only">{{ $t('editor.title_hint') }}</span>

        <span
          class="hidden shrink-0 items-center gap-x-1.5 rounded-full px-2 py-[3px] text-[11px] font-semibold md:inline-flex"
          :class="statusBadge.classes"
        >
          <span class="h-1.5 w-1.5 rounded-full" :class="statusBadge.dotClass" aria-hidden="true" />
          {{ statusBadge.label }}
        </span>
      </div>

      <!-- End zone (RTL leftmost). Under RTL flex the source order flows
           right → left visually, so the publish CTA lands at the far-left edge
           by being last. Order (source → visual right→left):
             undo/redo → save state → help → overflow → publish CTA. -->
      <div class="flex shrink-0 flex-nowrap items-center gap-x-1 sm:gap-x-1.5">
        <!-- Each wrapper owns the responsive display so a child's own
             `inline-flex` base class can't win the cascade over `hidden`
             (Tailwind emits both as `display` utilities, so which one wins is
             stylesheet order, not class order — the previous
             `class="hidden sm:inline-flex"` passed straight to
             FormEditorSaveState silently never applied, which is what made the
             mobile header wrap onto four rows). -->
        <div class="hidden shrink-0 items-center sm:flex">
          <UndoRedo />
        </div>

        <div class="hidden shrink-0 items-center lg:flex">
          <FormEditorSaveState
            variant="inline"
            :guest="isGuest"
            @retry="emit('save-form')"
          />
        </div>

        <!-- Help is a menu rather than a direct action because there are now two
             kinds of help: replaying the guided tour, and talking to a human.
             The tour entry is the reason this renders even without Crisp. -->
        <UDropdownMenu
          :items="helpMenuItems"
          :content="{ align: 'end', side: 'bottom' }"
          class="hidden sm:block"
        >
          <!-- No UTooltip here: the dropdown trigger renders `as-child` and
               needs a real element to merge onto, which a tooltip root is not.
               `title` keeps the hover hint without the nesting risk. -->
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-question-mark-circle"
            class="h-9 w-9 shrink-0 justify-center rounded-lg px-0 text-ink-600 shadow-none t-fast transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-50 hover:text-ink-900"
            data-tour-replay="form-builder"
            :aria-label="$t('editor.help_button')"
            :title="$t('editor.help_button')"
          />
        </UDropdownMenu>

        <!-- Below sm the secondary actions live behind one overflow trigger so
             the title keeps a usable share of a 390px viewport. -->
        <UDropdownMenu
          :items="compactMenuItems"
          :content="{ align: 'end', side: 'bottom', onCloseAutoFocus: preserveMoveFocus }"
          class="sm:hidden"
          @update:open="rememberCompactMenuFocus"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-ellipsis-vertical"
            class="h-9 w-9 shrink-0 justify-center rounded-lg px-0 text-ink-600 shadow-none t-fast hover:bg-ink-50 hover:text-ink-900"
            :aria-label="$t('editor.more_actions')"
          />
        </UDropdownMenu>

        <slot name="before-save" />

        <UTooltip arrow :content="{ side: 'bottom' }">
          <template #content>
            <UKbd value="meta" size="xs" />
            <UKbd value="s" size="xs" />
          </template>
          <TrackClick name="save_form_click">
            <UButton
              :color="primaryCta.color"
              size="sm"
              data-testid="save-form-button"
              data-tour="publish"
              class="editor-primary-cta h-9 shrink-0 justify-center rounded-lg px-2.5 text-sm font-semibold t-fast transition-[transform,box-shadow,filter] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-safe:active:translate-y-0 sm:px-3.5"
              :loading="updateFormLoading"
              :class="saveButtonClass"
              :icon="primaryCta.icon"
              :aria-label="primaryCta.label"
              @click="emit('primary-cta', primaryCta.intent)"
            >
              <span class="truncate" aria-hidden="true">{{ primaryCta.compactLabel }}</span>
            </UButton>
          </TrackClick>
        </UTooltip>
      </div>
    </div>

    <!-- Mobile-only save state: a full-width, one-line status strip below the
         header. Keeps the "did my work persist?" signal visible on phones
         without stealing width from the action row. -->
    <div
      v-if="showMobileSaveStrip"
      class="flex items-center justify-center border-t border-ink-100/70 px-3 py-1 lg:hidden"
    >
      <FormEditorSaveState
        variant="inline"
        :guest="isGuest"
        @retry="emit('save-form')"
      />
    </div>

    <FormSettingsModal
      v-if="hasLoadedSettingsModal"
      v-model="settingsModal"
      v-model:active-tab="settingsActiveTab"
      @close="settingsModal = false"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import UndoRedo from '~/components/open/editors/UndoRedo.vue'
import FormEditorSaveState from '~/components/open/forms/components/FormEditorSaveState.vue'
import TrackClick from '~/components/global/TrackClick.vue'
import { formsApi } from '~/api/forms'
import { fieldDir } from '~/lib/bidi.js'
import { useAppDirection } from '~/composables/useAppDirection'
import { useSignedAllowance } from '~/composables/useSignedAllowance'

const FormSettingsModal = defineAsyncComponent(() =>
  import('~/components/open/forms/components/form-components/FormSettingsModal.vue')
)

defineProps({
  backButton: {
    type: Boolean,
    default: true,
  },
  /**
   * What the back button says it will do. The visible glyph stays short
   * ("חזרה") so the header does not reflow, but the tooltip and the
   * accessible name name the destination — "back" on its own leaves the
   * person to guess whether they are about to lose the editor, the form, or
   * the whole dashboard.
   */
  backTooltip: {
    type: String,
    default: '',
  },
  updateFormLoading: {
    type: Boolean,
    required: true,
  },
  saveButtonClass: {
    type: String,
    default: '',
  },
  /**
   * Whether to offer the AI assistant. False for a guest editor: there is no
   * account to meter an allowance against, so the locked state would send them
   * to an upgrade flow they cannot complete.
   */
  showAiAssistant: {
    type: Boolean,
    default: true,
  },
  /** A guest editor: nothing is saved until the guest signs up on publish. */
  isGuest: {
    type: Boolean,
    default: false,
  },
  /** Whether the form carries any rule at all — see the button's own comment. */
  hasLogic: {
    type: Boolean,
    default: false,
  },
})

// Formy: the navbar exposes a single primary CTA whose label and intent
// flex with form.visibility (Publish-as-Milestone UX):
//   - draft           -> 'פרסום טופס' (intent: 'publish' → flip visibility + go to share page)
//   - public / closed -> 'שיתוף'      (intent: 'share'   → save + go to share page)
//
// In all cases the editor lands the user on the share page after a successful
// save so the CTA always ends on the distribution milestone.
// Cmd/Ctrl+S still emits the silent 'save-form' event so the keyboard shortcut
// never navigates and never publishes a draft.
const emit = defineEmits(['go-back', 'save-form', 'primary-cta', 'start-tour', 'open-ai-chat', 'open-logic-overview'])

defineShortcuts({
  meta_s: {
    usingInput: true,
    handler: () => emit('save-form'),
  },
})

const workingFormStore = useWorkingFormStore()
const { isRtl } = useAppDirection()
const { t } = useI18n()
const crisp = useCrisp()
const support = useSupport()
const alert = useAlert()
const { user } = useCurrentActor()

const form = computed(() => workingFormStore.content)
const { canUndo, canRedo, saveError, isSaving } = storeToRefs(workingFormStore)
const { state: signedAllowanceState } = useSignedAllowance(form)

let compactMenuFocusNonce = workingFormStore.repeaterChildFocusNonce
const rememberCompactMenuFocus = (open) => {
  if (open) compactMenuFocusNonce = workingFormStore.repeaterChildFocusNonce
}
const preserveMoveFocus = (event) => {
  // Move history owns the restored field focus, not the closing menu trigger.
  if (workingFormStore.repeaterChildFocusNonce !== compactMenuFocusNonce) {
    event.preventDefault()
  }
}

const settingsModal = ref(false)
const hasLoadedSettingsModal = ref(false)
const settingsActiveTab = ref('general')
const openSettingsModal = (tab = 'general') => {
  settingsActiveTab.value = typeof tab === 'string' ? tab : 'general'
  hasLoadedSettingsModal.value = true
  settingsModal.value = true
}

defineExpose({ openSettingsModal })

const backIcon = computed(() =>
  isRtl.value ? 'heroicons:arrow-right-20-solid' : 'heroicons:arrow-left-20-solid'
)

const titlePlaceholder = computed(() => t('editor.title_placeholder'))
const headingText = computed(() => (form.value?.title || '').trim() || titlePlaceholder.value)

// The compact strip is noise once everything is quietly saved, so it only
// surfaces while a save is in flight or after a failure — the two moments the
// author actually needs the signal on a phone.
const showMobileSaveStrip = computed(() => Boolean(isSaving.value || saveError.value))

// Explicit foreground/background pairs rather than Nuxt UI's `soft` variant:
// the amber soft pairing rendered #fe9a00 on #fdf4e5 (1.95:1), far below the
// 4.5:1 WCAG AA threshold for this 11px label. A status dot replaces the glyph
// so the badge reads as state rather than as another action.
const statusBadge = computed(() => {
  if (form.value?.visibility === 'draft') {
    return {
      label: t('editor.status.draft'),
      classes: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/70',
      dotClass: 'bg-amber-500',
    }
  }
  if (form.value?.visibility === 'closed') {
    return {
      label: t('editor.status.closed'),
      classes: 'bg-ink-100 text-ink-700 ring-1 ring-inset ring-ink-200',
      dotClass: 'bg-ink-400',
    }
  }
  // Live, but nobody can sign it until the account's signed documents reset
  // or it upgrades: not plainly "published".
  if (signedAllowanceState.value === 'exhausted') {
    return {
      label: t('signed_allowance.badge_paused'),
      classes: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/70',
      dotClass: 'bg-amber-500',
    }
  }
  return {
    label: t('editor.status.published'),
    classes: 'bg-green-50 text-green-800 ring-1 ring-inset ring-green-200/70',
    dotClass: 'bg-green-500',
  }
})

// Publish-as-Milestone primary CTA. Drives label/icon/colour and the intent
// payload emitted on click. Falls back to the 'save' branch for any unknown
// visibility so a malformed form never strands the user without a save action.
// `compactLabel` is the visible text (kept short so the CTA fits a 390px row);
// `label` stays the full phrase for assistive tech via aria-label.
const primaryCta = computed(() => {
  if (form.value?.visibility === 'draft') {
    return {
      label: t('editor.save.publish_form'),
      compactLabel: t('editor.save.publish_short'),
      icon: 'i-heroicons-arrow-up-tray',
      color: 'primary',
      intent: 'publish',
    }
  }
  return {
    label: t('editor.share_popover.trigger_label'),
    compactLabel: t('editor.share_popover.trigger_label'),
    icon: 'i-heroicons-share',
    color: 'primary',
    intent: 'share',
  }
})

// Shared by the sm+ help menu and the compact overflow menu, so the two never
// drift apart. Direct contact and the tour never depend on a chat provider.
const helpMenuItems = computed(() => ([
  {
    label: t('support.launcher'),
    icon: 'i-heroicons-chat-bubble-left-right',
    onSelect: () => support.open(),
  },
  {
    label: t('editor.tour.replay'),
    icon: 'i-heroicons-map',
    // Emitted upward rather than started here: only the editor can close the
    // field palette and select the build tab first, and a tour that starts on
    // top of a scrim-backed overlay highlights things the user cannot reach.
    onSelect: () => emit('start-tour'),
  },
  ...(crisp.isEnabled ? [{
    label: t('editor.help_button'),
    icon: 'i-heroicons-chat-bubble-left-right',
    onSelect: () => crisp.openHelpdesk(),
  }] : []),
]))

const compactMenuItems = computed(() => ([
  [
    {
      label: t('editor.undo'),
      icon: 'i-material-symbols-undo',
      disabled: !canUndo.value,
      onSelect: () => workingFormStore.undo(),
    },
    {
      label: t('editor.redo'),
      icon: 'i-material-symbols-redo',
      disabled: !canRedo.value,
      onSelect: () => workingFormStore.redo(),
    },
  ],
  [
    // Only in the compact menu. This exists to get somebody off a phone and
    // onto a keyboard, so on a desktop it is an offer to go where they already
    // are.
    {
      label: t('editor.desktop_handoff.action'),
      icon: 'i-heroicons-computer-desktop',
      disabled: sendingDesktopLink.value || !form.value?.id,
      onSelect: sendDesktopLink,
    },
    {
      label: t('editor.settings_button'),
      icon: 'i-heroicons-cog-6-tooth',
      onSelect: openSettingsModal,
    },
    ...helpMenuItems.value,
  ],
]))

/**
 * Email the author a link back to this form on a desktop.
 *
 * Asked for, not guessed at. This used to fire on its own the moment a form
 * opened on a narrow viewport, so an author who spent an evening setting up
 * three forms on their phone got three notes telling them to use a computer —
 * none of which they had asked for, all of which read as nagging, and one
 * account received four of our emails inside an hour largely because of it.
 *
 * The server still holds the cooldown and the contact budget, so pressing this
 * twice cannot produce a second email. That is why the confirmation says the
 * note is on its way rather than claiming it has landed.
 */
const sendingDesktopLink = ref(false)

function sendDesktopLink() {
  const id = form.value?.id
  if (!id || sendingDesktopLink.value) return

  sendingDesktopLink.value = true

  formsApi.mobileEditorEmail(id)
    .then(() => {
      // Names the address. "Sent" alone leaves somebody checking the wrong
      // inbox, and this is the one moment they are about to switch devices and
      // stop being able to ask us which one it was.
      const email = user.value?.email
      alert.success(
        email
          ? t('editor.desktop_handoff.sent_to', { email })
          : t('editor.desktop_handoff.sent'),
        5000,
      )
    })
    .catch(() => {
      alert.error(t('editor.desktop_handoff.failed'))
    })
    .finally(() => {
      sendingDesktopLink.value = false
    })
}

// Enter commits the edit by removing focus; meta+s still saves via the
// global shortcut. Prevents accidental form submission inside any wrapping
// <form> ancestor.
const onTitleEnter = (event) => {
  event.target?.blur?.()
}

</script>

<style>
/* NOT scoped, deliberately. The CTA is a `UButton` nested inside `UTooltip` >
   `TrackClick`, so Vue's scope id never reaches the rendered `<button>` — a
   `scoped` block here compiles to `.editor-primary-cta[data-v-x]` and matches
   nothing. The class name is unique to this control, so a global rule is safe.

   The publish/share CTA is the one control in the header that ships work, so it
   carries a soft brand lift instead of the flat fill every other button in the
   row uses. Kept to elevation and a hairline highlight — no gradient, no colour
   it does not already own.

   `:focus-visible` re-states a ring because every rule here sets `box-shadow`,
   and `box-shadow` is exactly how this app draws its focus indicator
   (css/app.css blanks the outline and paints a two-stop shadow instead). Nuxt
   UI's own `focus-visible:outline-*` utilities are layered, so they lose to
   that unlayered reset and cannot serve as a fallback. */
.editor-primary-cta {
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.16) inset,
    0 6px 16px -8px rgba(37, 99, 235, 0.75);
}

.editor-primary-cta:not(:disabled):hover {
  filter: brightness(1.04);
  box-shadow:
    0 1px 0 rgba(255, 255, 255, 0.16) inset,
    0 10px 22px -10px rgba(37, 99, 235, 0.8);
}

/* While a save is in flight the button is disabled; it should read as busy, not
   as raised. */
.editor-primary-cta:disabled {
  box-shadow: none;
}

.editor-primary-cta:focus-visible {
  outline: 2px solid transparent;
  outline-offset: 2px;
  box-shadow:
    0 0 0 2px #ffffff,
    0 0 0 4px var(--color-focus-ring),
    0 6px 16px -8px rgba(37, 99, 235, 0.75);
}
</style>
