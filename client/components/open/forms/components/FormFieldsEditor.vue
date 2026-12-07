<template>
  <!--
    Formy: the form's field list.

    Interaction model
    -----------------
    * The whole row is a pointer target for "open this field's settings"; the
      click handler bails out when the event started on a nested control so the
      inline rename, the toggles and the drag grip keep their own behaviour.
      Keyboard and screen-reader users get the explicit settings button, which
      carries the same action with a real accessible name.
    * Grips support arrow-key reordering as well as pointer dragging.
    * State is readable without colour alone: hidden fields get an explicit
      "hidden" chip, required fields a red asterisk *and* a
      title/aria-label, and the selected row an inset ring plus a start-edge
      accent bar.
    * Page breaks are structural, not fields, so they render as a labelled
      divider instead of masquerading as another input row.
  -->
  <div ref="editorRoot" class="ff-field-list relative flex h-full min-w-0 flex-col bg-surface-sunken">
    <p :id="reorderHintId" class="sr-only">{{ $t('editor.form_field.reorder_hint') }}</p>
    <p role="status" aria-live="polite" aria-atomic="true" class="sr-only">{{ reorderAnnouncement }}</p>
    <p role="status" aria-live="polite" aria-atomic="true" class="sr-only">{{ moveAnnouncement }}</p>
    <!-- Empty state -->
    <!--
      `&& !botProtectionActive`: a form can end up with protection on and no
      fields left. Showing the "add your first field" empty state there would
      hide the one block that is still on the form, and with it the only way to
      remove it from this pane.
    -->
    <div
      v-if="fields.length === 0 && !botProtectionActive"
      class="mx-4 my-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink-200 bg-white/70 px-6 py-14 text-center"
    >
      <div class="ff-empty-orb mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-brand-600">
        <Icon
          name="heroicons:squares-plus"
          class="h-7 w-7"
          aria-hidden="true"
        />
      </div>
      <p class="text-[15px] font-semibold tracking-tight text-ink-900">
        {{ $t('editor.form_field.empty_title') }}
      </p>
      <p class="mt-1.5 max-w-[17rem] text-[13px] leading-6 text-ink-500">
        {{ $t('editor.form_field.empty_body') }}
      </p>
      <UButton
        color="primary"
        icon="i-heroicons-plus"
        size="sm"
        class="mt-5 px-3.5"
        data-tour="add-field"
        @click.prevent="openAddFieldSidebar"
      >
        {{ $t('editor.form_field.add_first_field') }}
      </UButton>
    </div>

    <!-- Block list -->
    <div
      v-else
      class="flex min-h-0 flex-1 flex-col"
    >
      <div
        ref="listScroll"
        class="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4"
      >
        <!--
          The card is a wrapper rather than the sortable itself, because bot
          protection has to sit inside the same card while staying outside the
          sortable: it is not one of `fields`, and an extra DOM child would
          shift every index vue-draggable reports on drop.
        -->
        <div class="edge-clip relative mx-auto w-full overflow-hidden rounded-2xl border border-edge bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_20px_-18px_rgba(15,23,42,0.28)]">
        <VueDraggable
          :model-value="fields"
          data-tour="fields-list"
          group="form-elements"
          item-key="id"
          class="w-full divide-y divide-ink-100"
          handle=".field-drag-handle"
          ghost-class="ff-drag-ghost"
          drag-class="shadow-lg"
          :animation="200"
          role="list"
          :aria-label="$t('editor.form_field.list_aria_label')"
          @add="handleDragAdd"
          @update="handleDragUpdate"
          @start="handleDragStart"
          @end="workingFormStore.endExistingFieldDrag()"
        >
          <template #default>
            <div
              v-for="(element, index) in fields"
              :key="element.id || index"
              role="listitem"
              class="ff-row repeater-move-transfer group/row relative mx-auto w-full transition-colors"
              :class="rowClasses(element, index)"
              :data-field-index="index"
              :data-field-id="element.id"
              @click="onRowClick(index, $event)"
            >
              <!-- Selected accent bar. Sits on the inline-start edge so it reads
                   correctly in both RTL and LTR. -->
              <span
                v-if="isBeingEdited(index)"
                class="pointer-events-none absolute inset-y-0 start-0 w-0.5 bg-brand-500"
                aria-hidden="true"
              />

              <!-- Page break: a structural divider, not a field. -->
              <div
                v-if="element && element.type === 'nf-page-break'"
                class="flex items-center gap-x-2 py-2.5 pe-2 ps-1.5"
              >
                <UTooltip arrow :text="$t('editor.form_field.drag_field', { name: element.name })">
                  <button
                    type="button"
                    :class="dragHandleClasses"
                    :aria-label="$t('editor.form_field.drag_field', { name: element.name })"
                    :aria-describedby="reorderHintId"
                    :title="$t('editor.form_field.reorder_hint')"
                    aria-keyshortcuts="ArrowUp ArrowDown"
                    @click.stop
                    @keydown="onReorderKeydown(index, $event)"
                  >
                    <Icon
                      name="heroicons:bars-2"
                      class="h-4 w-4 rotate-90"
                    />
                  </button>
                </UTooltip>

                <span class="flex min-w-0 flex-1 items-center gap-x-2">
                  <span class="h-px flex-1 bg-brand-100" aria-hidden="true" />
                  <span class="inline-flex shrink-0 items-center gap-x-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
                    <Icon name="heroicons:scissors-20-solid" class="h-3.5 w-3.5" aria-hidden="true" />
                    {{ $t('editor.form_field.page_break') }}
                  </span>
                  <span class="h-px flex-1 bg-brand-100" aria-hidden="true" />
                </span>

                <UTooltip arrow :text="$t('editor.form_field.open_settings')">
                  <button
                    type="button"
                    :class="[actionButtonClasses, isBeingEdited(index) ? 'bg-brand-100/70 text-brand-700' : 'text-ink-500 hover:bg-brand-50 hover:text-brand-600']"
                    class="field-settings-button"
                    :aria-label="$t('editor.form_field.settings_for_field', { name: element.name })"
                    :aria-expanded="isBeingEdited(index)"
                    @click.stop="editOptions(index)"
                  >
                    <Icon
                      name="heroicons:cog-8-tooth-solid"
                      class="h-4 w-4"
                    />
                  </button>
                </UTooltip>
              </div>

              <!--
                Regular field row.

                The name is the only thing rendered at full contrast. The three
                controls beside it sit in one quiet cluster that only picks up a
                surface on hover, so a 20-field form reads as a list of field
                names rather than as sixty buttons. State stays legible without
                hovering: the asterisk toggle turns red when the field is
                required, and a hidden field gets an explicit chip plus a
                readable name.
              -->
              <div
                v-else-if="element"
                class="ff-field-row grid items-start gap-x-1.5 gap-y-1 py-2 pe-2 ps-1.5"
              >
                <!-- Drag affordance. The grip is the only drag origin so the row
                     click can safely mean "open settings". -->
                <button
                  type="button"
                  :class="dragHandleClasses"
                  :aria-label="$t('editor.form_field.drag_field', { name: element.name })"
                  :aria-describedby="reorderHintId"
                  :title="$t('editor.form_field.reorder_hint')"
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  @click.stop
                  @keydown="onReorderKeydown(index, $event)"
                >
                  <Icon
                    name="heroicons:bars-2"
                    class="h-4 w-4 rotate-90"
                  />
                </button>

                <BlockTypeIcon
                  v-if="element.type && typeof element.type === 'string'"
                  :type="element.type"
                  class="shrink-0"
                />

                <!-- Field name: click to rename in place. -->
                <div class="ff-field-name min-w-0">
                  <EditableTag
                    class="min-h-9 min-w-0 w-full text-[14px] text-ink-800 sm:min-h-7"
                    content-class="text-base sm:text-sm"
                    :model-value="element.name"
                    :aria-label="$t('editor.form_field.rename_field', { name: element.name })"
                    @update:model-value="onChangeName(element, $event)"
                  >
                    <span
                      dir="auto"
                      class="ff-field-label block w-full cursor-text whitespace-normal py-1.5 font-medium leading-6 text-ink-800 [overflow-wrap:anywhere] sm:py-0.5"
                    >
                      {{ element.name }}
                    </span>
                  </EditableTag>

                  <!-- State stays below the name, so hidden/locked fields have
                       as much room for their label as every other field. -->
                  <div v-if="element.hidden || element.ai_locked" class="flex flex-wrap items-center gap-1 px-2 pt-0.5">
                    <span
                      v-if="element.hidden"
                      data-testid="field-hidden-indicator"
                      class="rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600"
                    >{{ $t('editor.form_field.hidden_short') }}</span>

                    <UTooltip
                      v-if="element.ai_locked"
                      arrow
                      :text="$t('editor.form_field.ai_locked_hint')"
                    >
                      <span
                        class="flex shrink-0 items-center text-ink-500"
                        data-testid="field-ai-locked-indicator"
                        :aria-label="$t('editor.form_field.ai_locked_hint')"
                        role="img"
                      >
                        <Icon
                          name="heroicons:lock-closed-16-solid"
                          class="h-3.5 w-3.5"
                        />
                      </span>
                    </UTooltip>
                  </div>
                </div>

                <div class="ff-actions flex shrink-0 items-center gap-x-0.5 rounded-lg p-0.5">
                  <RepeaterMoveMenu
                    v-if="element.type !== 'repeater' && hasRepeaters"
                    :field-id="element.id"
                    compact
                  />
                  <!--
                    Required indicator (also acts as toggle).

                    Quiet at rest unless it is *on*. The asterisk is the row's
                    required indicator as well as its control, and rendering a
                    grey one on every optional field made twenty rows carry
                    twenty marks that all meant "no". Absence now means optional
                    and a red asterisk means required, which is both less ink
                    and a truer signal; the control itself comes back on hover,
                    focus, touch, and while the row is selected.
                  -->
                  <UTooltip
                    v-if="element.type && typeof element.type === 'string' && !element.type.startsWith('nf-')"
                    :text="isLockedHidden(element) ? $t('editor.field_state.locked_by_generated_id') : (element.required ? $t('editor.form_field.make_optional') : $t('editor.form_field.make_required'))"
                    arrow
                  >
                    <button
                      type="button"
                      :class="[
                        actionButtonClasses,
                        'ff-action',
                        element.required
                          ? 'ff-action--on text-red-600 hover:bg-red-50'
                          : 'text-ink-500 hover:bg-red-50 hover:text-red-600',
                      ]"
                      :aria-pressed="Boolean(element.required)"
                      :aria-label="element.required ? $t('editor.form_field.make_optional') : $t('editor.form_field.make_required')"
                      :disabled="isLockedHidden(element)"
                      @click.stop="toggleRequired(element)"
                    >
                      <!--
                        A drawn asterisk rather than the "*" character. The
                        glyph's ink sits at cap height inside its em box, so a
                        text asterisk centres its *box* and parks the mark ~4px
                        above the optical centre of the eye and cog beside it —
                        the one visibly crooked thing in a row of three
                        controls. This path is centred on its own viewBox, so
                        it lines up with the icons at every size, and its stroke
                        weight is tuned to sit beside their solid fills.
                      -->
                      <svg
                        class="h-4 w-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2.75"
                        stroke-linecap="round"
                        aria-hidden="true"
                      >
                        <path d="M12 6.5v11M17.196 9.25 6.804 14.75M6.804 9.25l10.392 5.5" />
                      </svg>
                    </button>
                  </UTooltip>

                  <!-- Hidden toggle. Same rule as the asterisk: a hidden field
                       keeps its struck-through eye at all times, a visible one
                       does not need an icon to say so. -->
                  <UTooltip arrow :text="isLockedHidden(element) ? $t('editor.field_state.locked_by_generated_id') : (element.hidden ? $t('editor.form_field.show_field') : $t('editor.form_field.hide_field'))">
                    <button
                      type="button"
                      :class="[
                        actionButtonClasses,
                        'ff-action',
                        element.hidden
                          ? 'ff-action--on text-ink-600 hover:bg-ink-100'
                          : 'text-ink-500 hover:bg-ink-100 hover:text-ink-700',
                      ]"
                      :aria-pressed="Boolean(element.hidden)"
                      :aria-label="element.hidden ? $t('editor.form_field.show_field') : $t('editor.form_field.hide_field')"
                      :disabled="isLockedHidden(element)"
                      @click.stop="toggleHidden(element)"
                    >
                      <Icon
                        :name="element.hidden ? 'heroicons:eye-slash-solid' : 'heroicons:eye-solid'"
                        class="h-4 w-4"
                      />
                    </button>
                  </UTooltip>

                  <!-- Settings. The whole row already opens this panel, so the
                       cog is a redundant target for a pointer; it stays for the
                       keyboard, for assistive tech, and as the visible marker of
                       which row the inspector is currently showing. -->
                  <UTooltip arrow :text="$t('editor.form_field.open_settings')">
                    <button
                      type="button"
                      :class="[
                        actionButtonClasses,
                        'ff-action',
                        isBeingEdited(index)
                          ? 'ff-action--on bg-white text-brand-700 shadow-sm'
                          : 'text-ink-500 hover:bg-white hover:text-brand-600',
                      ]"
                      class="field-settings-button"
                      :aria-label="$t('editor.form_field.settings_for_field', { name: element.name })"
                      :aria-expanded="isBeingEdited(index)"
                      @click.stop="editOptions(index)"
                    >
                      <Icon
                        name="heroicons:cog-8-tooth-solid"
                        class="h-4 w-4"
                      />
                    </button>
                  </UTooltip>
                </div>
              </div>
              <RepeaterMoveDropTarget
                v-if="element.type === 'repeater'"
                :repeater-id="element.id"
              />
            </div>
          </template>
        </VueDraggable>

        <!--
          Bot protection: pinned, never dragged.

          It is a form setting shown as a block (see `~/lib/forms/bot-protection`),
          so it is not in `fields` and it does not get a grip — the check has to
          run last, and a grip that refuses to move is worse than no grip. The
          row says so in words rather than leaving the missing handle to be
          read as a bug.
        -->
        <div
          v-if="botProtectionActive"
          data-testid="bot-protection-row"
          class="ff-row relative w-full border-t border-ink-100 bg-white transition-colors hover:bg-ink-50/70"
        >
          <div class="flex items-center gap-x-1.5 py-2 pe-2 ps-1.5">
            <!--
              Where every other row keeps its grip. Left empty rather than
              filled with a symbol: the column has to stay aligned, but a lock
              here would collide with the lock the field palette uses for
              "requires a login", and the row already says "always last" in
              words directly underneath.
            -->
            <span
              class="inline-flex h-9 w-9 shrink-0 sm:h-7 sm:w-6"
              aria-hidden="true"
            />

            <BlockTypeIcon :type="BOT_PROTECTION_TYPE" class="shrink-0" />

            <div class="flex min-w-0 grow flex-col justify-center ps-1">
              <span class="truncate text-[14px] font-medium leading-5 text-ink-800">
                {{ $t('editor.bot_protection.title') }}
              </span>
              <span class="truncate text-[11px] leading-4 text-ink-500">
                {{ $t('editor.bot_protection.always_last') }}
              </span>
            </div>

            <div class="ff-actions flex shrink-0 items-center gap-x-0.5 rounded-lg p-0.5">
              <UTooltip arrow :text="$t('editor.bot_protection.settings')">
                <button
                  type="button"
                  data-testid="bot-protection-row-settings"
                  :class="[actionButtonClasses, 'ff-action text-ink-500 hover:bg-ink-100 hover:text-brand-600']"
                  :aria-label="$t('editor.bot_protection.settings')"
                  @click.stop="openBotProtectionSettings"
                >
                  <Icon name="heroicons:cog-8-tooth-solid" class="h-4 w-4" />
                </button>
              </UTooltip>

              <UTooltip arrow :text="$t('editor.bot_protection.remove')">
                <button
                  type="button"
                  data-testid="bot-protection-row-remove"
                  :class="[actionButtonClasses, 'ff-action text-ink-500 hover:bg-rose-50 hover:text-rose-600']"
                  :aria-label="$t('editor.bot_protection.remove')"
                  @click.stop="removeBotProtection"
                >
                  <Icon name="heroicons:trash-solid" class="h-4 w-4" />
                </button>
              </UTooltip>
            </div>
          </div>
        </div>
        </div>

        <!--
          The add CTA trails the last row so it reads as the next step in the
          list instead of floating at the bottom of a tall empty pane. On a long
          (scrolling) list that button is off-screen, so the footer grows a
          compact duplicate — see listOverflows.
        -->
        <button
          type="button"
          class="ff-add-cta mt-3 flex w-full items-center justify-center gap-x-2 rounded-2xl border border-dashed border-ink-300 bg-white/60 px-4 py-3.5 text-sm font-semibold text-ink-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-1"
          :data-tour="listOverflows ? undefined : 'add-field'"
          @click="openAddFieldSidebar"
        >
          <Icon
            name="heroicons:plus-20-solid"
            class="h-5 w-5"
            aria-hidden="true"
          />
          {{ $t('editor.field_panel.add_field') }}
        </button>
      </div>

      <div class="flex shrink-0 items-center justify-between gap-x-3 border-t border-ink-100 bg-white/70 px-3 py-2 backdrop-blur sm:px-4">
        <p class="text-xs font-medium text-ink-500 tabular-nums">
          {{ fields.length === 1
            ? $t('editor.form_field.count_one')
            : $t('editor.form_field.count_other', { count: fields.length }) }}
        </p>

        <button
          v-if="listOverflows"
          type="button"
          class="flex min-h-9 items-center gap-x-1.5 rounded-lg border border-ink-200 bg-white px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:border-brand-300 hover:bg-brand-50/70 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-1 sm:min-h-8"
          data-tour="add-field"
          @click="openAddFieldSidebar"
        >
          <Icon
            name="heroicons:plus-20-solid"
            class="h-4 w-4"
            aria-hidden="true"
          />
          {{ $t('editor.field_panel.add_field') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { storeToRefs } from 'pinia'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { VueDraggable } from 'vue-draggable-plus'
import { shouldIgnoreTopLevelDragUpdate } from '~/lib/forms/repeater-move'
import EditableTag from '~/components/app/EditableTag.vue'
import blocksTypes from '~/data/blocks_types.json'
import { BOT_PROTECTION_TYPE, isBotProtectionEnabled } from '~/lib/forms/bot-protection'
import { useWorkingFormStore } from '~/stores/working_form'
import BlockTypeIcon from './BlockTypeIcon.vue'
import RepeaterMoveMenu from './RepeaterMoveMenu.vue'
import RepeaterMoveDropTarget from './RepeaterMoveDropTarget.vue'

const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: workspace } = useCurrentWorkspace()
const { t } = useI18n()
const fields = computed(() => form.value?.properties || [])
const hasRepeaters = computed(() => fields.value.some(field => field.type === 'repeater'))
const botProtectionActive = computed(() => isBotProtectionEnabled(form.value))

// Provided by FormEditor; the settings modal lives in the navbar.
const openSettings = inject('formy:editor:openSettings', null)

function openBotProtectionSettings() {
  openSettings?.('security')
}

function removeBotProtection() {
  workingFormStore.setBotProtection(false)
}
const editorRoot = ref(null)
const listScroll = ref(null)
const listOverflows = ref(false)
const reorderHintId = useId()
const reorderAnnouncement = ref('')
const moveAnnouncement = computed(() => {
  const notice = workingFormStore.repeaterMoveNotice
  return notice && notice.origin !== 'preview'
    ? t(`editor.field_options.repeater.move_${notice.kind}`, { name: notice.fieldName, list: notice.repeaterName })
    : ''
})

const actionButtonClasses = 'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:cursor-not-allowed disabled:opacity-50 sm:h-7 sm:w-7'
// Keep the drag selector in the shared class so page breaks get it too.
// `ff-grip` dims it at rest: unlike the cog and the toggles it must never
// vanish, because a grip nobody can see is a list nobody knows is reorderable.
const dragHandleClasses = 'field-drag-handle ff-grip cursor-grab touch-none active:cursor-grabbing inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-500 transition-colors hover:bg-ink-100 hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 sm:h-7 sm:w-6'

function rowElement(index) {
  return listScroll.value?.querySelector(`[data-field-index="${index}"]`)
}

function revealRow(row) {
  row?.scrollIntoView({
    block: 'nearest',
    behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
}

function syncListOverflow() {
  const el = listScroll.value
  listOverflows.value = !!el && el.scrollHeight - el.clientHeight > 4
}

// Observe the ref, not just the element present on mount: an empty form creates
// its scroller only after the first field is added.
useResizeObserver(listScroll, syncListOverflow)
useEventListener('resize', syncListOverflow)
watch(listScroll, syncListOverflow, { flush: 'post' })
watch(() => fields.value.length, syncListOverflow, { flush: 'post' })
let selectedFieldId = null
watch(() => workingFormStore.selectedFieldIndex, (index, previousIndex) => {
  const previousId = selectedFieldId
  selectedFieldId = fields.value[index]?.id
  nextTick(() => {
    if (workingFormStore.selectedFieldIndex !== index) return
    if (Number.isInteger(index) && index >= 0) {
      revealRow(rowElement(index))
      return
    }
    if (!previousId || fields.value.some(field => field.id === previousId)
      || workingFormStore.showEditFieldSidebar || workingFormStore.showAddFieldSidebar) return

    const row = rowElement(Math.min(previousIndex, fields.value.length - 1))
    const target = row?.querySelector('.field-settings-button')
      || editorRoot.value?.querySelector('[data-tour="add-field"]')
    target?.focus({ preventScroll: true })
    if (row) revealRow(row)
  })
}, { flush: 'sync', immediate: true })

watch(() => form.value?.properties, () => {
  const activeControl = listScroll.value?.contains(document.activeElement) ? document.activeElement : null
  if (activeControl) {
    nextTick(() => {
      // Moving a keyed row can drop browser focus, including during undo/redo.
      // Never take it back from an inspector or control that intentionally took it.
      if (activeControl.isConnected && document.activeElement === document.body) {
        activeControl.focus({ preventScroll: true })
      }
    })
  }
}, { flush: 'sync' })

watch([() => workingFormStore.repeaterMoveNotice, fields], ([notice]) => {
  if (!notice?.focusPending || notice.kind !== 'undone'
    || notice.origin === 'preview' || workingFormStore.showEditFieldSidebar) return
  nextTick(() => {
    if (notice !== workingFormStore.repeaterMoveNotice || !notice.focusPending) return
    const row = rowElement(fields.value.findIndex(field => field.id === notice.fieldId))
    const handle = row?.querySelector('.field-drag-handle')
    handle?.focus({ preventScroll: true })
    if (handle && handle.ownerDocument.activeElement === handle) notice.focusPending = false
    revealRow(row)
  })
}, { flush: 'post', immediate: true })

function openAddFieldSidebar() {
  workingFormStore.openAddFieldSidebar(null)
}

function rowClasses(element, index) {
  const selected = isBeingEdited(index)
  return {
    'bg-ink-50/60': element.hidden && !selected,
    'bg-white hover:bg-ink-50/70': !element.hidden && !selected,
    '!bg-brand-50/70 ring-1 ring-inset ring-brand-200': selected,
    'cursor-pointer': !selected,
  }
}

function onRowClick(index, event) {
  if (event.target?.closest?.('button, a, input, select, textarea, [contenteditable], [role="button"]')) return
  editOptions(index)
}

function editOptions(index) {
  workingFormStore.openSettingsForField(index)
}

function onChangeName(field, newName) {
  field.name = newName
}

function isLockedHidden(field) {
  return !!(field.generates_uuid || field.generates_auto_increment_id)
}

function toggleHidden(field) {
  if (isLockedHidden(field)) return
  workingFormStore.flushHistory?.()
  field.hidden = !field.hidden
  field.disabled = false
  if (field.hidden) field.required = false
  if (field.hidden && field.remember_on_device === true) field.remember_on_device = false
}

function toggleRequired(field) {
  if (isLockedHidden(field)) return
  workingFormStore.flushHistory?.()
  field.required = !field.required
  field.disabled = false
  if (field.required) field.hidden = false
}

function isBeingEdited(index) {
  return !!workingFormStore.showEditFieldSidebar && index === workingFormStore.selectedFieldIndex
}

function moveField(oldIndex, newIndex) {
  if (!Number.isInteger(oldIndex) || !Number.isInteger(newIndex)
    || oldIndex < 0 || oldIndex >= fields.value.length
    || newIndex < 0 || newIndex >= fields.value.length || oldIndex === newIndex) return false

  workingFormStore.flushHistory?.()
  workingFormStore.moveField(oldIndex, newIndex)
  return true
}

function onReorderKeydown(index, event) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  event.stopPropagation()
  const newIndex = index + (event.key === 'ArrowUp' ? -1 : 1)
  if (!moveField(index, newIndex)) return

  nextTick(() => {
    const row = rowElement(newIndex)
    if (!row || !fields.value[newIndex]) return
    row?.querySelector('.field-drag-handle')?.focus({ preventScroll: true })
    revealRow(row)
    reorderAnnouncement.value = t('editor.form_field.field_moved', {
      name: fields.value[newIndex].name,
      position: newIndex + 1,
      count: fields.value.length,
    })
  })
}

function handleDragAdd(event) {
  const index = event?.newDraggableIndex ?? event?.newIndex
  const type = event?.clonedData
  if (!Number.isInteger(index) || index < 0 || index > fields.value.length
    || typeof type !== 'string' || !(Object.hasOwn(blocksTypes, type) || workingFormStore.blockPreset(type))) return

  // This list spans every page; its drop position is already an absolute index.
  workingFormStore.flushHistory?.()
  workingFormStore.addBlock(type, index, false, workspace.value)
}

function handleDragUpdate(event) {
  if (shouldIgnoreTopLevelDragUpdate(event)) return
  moveField(event?.oldIndex, event?.newIndex)
}

function handleDragStart(event) {
  const index = event?.oldDraggableIndex ?? event?.oldIndex
  workingFormStore.beginExistingFieldDrag(event?.data?.id ?? fields.value[index]?.id)
}
</script>

<style lang='scss'>
.v-popover {
  .trigger {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.ff-drag-ghost {
  border-color: var(--color-brand-200);
  background: var(--color-brand-50);
}
</style>

<style scoped>
.ff-field-list {
  container-type: inline-size;
}

.ff-field-row {
  grid-template-columns: auto auto minmax(0, 1fr) auto;
}

/* The cluster's hover plate (2px padding) bleeds into the row's padding
   rather than adding to it, so a one-line row is as tall as its controls. */
.ff-field-row > .ff-actions {
  margin-block: -2px;
}

/* The controls share the name's line at every rail width the editor allows
   (315px and up); long names wrap inside their own column instead. Only a
   container too narrow to leave the name a readable column drops the cluster
   onto a line of its own. The list's width, not the screen's, decides. */
@container (max-width: 259px) {
  .ff-field-row {
    grid-template-columns: auto auto minmax(0, 1fr);
  }

  .ff-field-row > .ff-actions {
    grid-column: 3;
    justify-self: end;
  }
}

/* Empty-state orb. A soft brand plate rather than a flat circle, so the one
   moment the pane has nothing to show still looks composed. */
.ff-empty-orb {
  background: linear-gradient(150deg, var(--color-brand-50) 0%, var(--color-accent-50) 100%);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

/* The row's action cluster only earns a surface while the row is hovered or
   focused. At rest the three controls read as faint glyphs, which is what lets
   a long field list scan as a list of names rather than as sixty buttons. */
.ff-actions {
  transition: background-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.ff-row:hover .ff-actions,
.ff-row:focus-within .ff-actions {
  background-color: rgba(255, 255, 255, 0.92);
  box-shadow: inset 0 0 0 1px var(--color-ink-100);
}

/*
  Controls that carry no state stay out of the way until the row is addressed.

  Opacity rather than `display` or `visibility` on purpose: the buttons keep
  their box, so the row never reflows as it lights up, and they stay in the tab
  order and the accessibility tree, so a keyboard or screen-reader user reaches
  exactly the same three controls a mouse user does. `:focus-within` on the row
  brings the cluster back the instant one of them takes focus.

  `--on` is the escape hatch for a control whose current value is the thing it
  is also indicating: a required asterisk, a struck-through eye, the cog of the
  row the inspector is showing. Those are state, not chrome, and never fade.
*/
.ff-action {
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.ff-action--on,
.ff-row:hover .ff-action,
.ff-row:focus-within .ff-action,
.ff-action:focus-visible {
  opacity: 1;
}

/* No hover on a touch screen, so there is no way to summon a faded control.
   Anything that cannot be revealed must never have been hidden. */
@media (hover: none) {
  .ff-action {
    opacity: 1;
  }
}

/* The grip dims rather than disappears: it is the only thing that says this
   list can be reordered, and that has to be legible before you touch a row. */
.ff-grip {
  opacity: 0.45;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.ff-row:hover .ff-grip,
.ff-row:focus-within .ff-grip,
.ff-grip:focus-visible {
  opacity: 1;
}

@media (hover: none) {
  .ff-grip {
    opacity: 1;
  }
}

.ff-add-cta {
  transition:
    border-color var(--dur) var(--ease-out),
    background-color var(--dur) var(--ease-out),
    color var(--dur) var(--ease-out);
}

.ff-add-cta:hover {
  border-style: solid;
  border-color: var(--color-brand-300);
  background-color: var(--color-brand-50);
  color: var(--color-brand-700);
}
</style>
