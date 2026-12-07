<template>
  <!--
    Add-field palette. The header AND the search box are sticky together: on a
    phone this panel covers the whole viewport, so scrolling into the layout
    blocks used to strand the user with no visible way to search or close.
  -->
  <div
    ref="paletteRoot"
    :class="['pb-16', { 'add-field-bounce': workingFormStore.sidebarBounce }]"
    @keydown="handleKeydown"
    tabindex="-1"
  >
    <div class="sticky top-0 z-10 border-b border-ink-100 bg-white/95 backdrop-blur">
      <div class="px-3 h-[60px] flex items-center">
        <div class="flex items-center w-full gap-x-2">
          <UButton
            size="sm"
            color="neutral"
            icon="i-heroicons-x-mark-20-solid"
            variant="ghost"
            class="h-9 w-9 shrink-0 justify-center px-0 text-ink-500 hover:bg-ink-100 hover:text-ink-800 sm:h-8 sm:w-8"
            :aria-label="$t('common.close')"
            @click="closeSidebar"
          />
          <h2 class="flex-grow truncate text-[15px] font-semibold tracking-tight text-ink-900">
            {{ $t('editor.field_panel.add_field') }}
          </h2>
          <AiFieldGenerator
            class="py-2 px-4"
          />
        </div>
      </div>

      <div class="pb-3 px-4">
        <UInput
          ref="searchInput"
          v-model="searchTerm"
          :dir="fieldDir(searchTerm)"
          :autofocus="shouldAutofocusSearch"
          variant="outline"
          class="w-full"
          :placeholder="$t('editor.field_panel.search_placeholder')"
          :aria-label="$t('editor.field_panel.search_placeholder')"
          icon="i-heroicons-magnifying-glass-solid"
          :ui="{ trailing: 'pe-1' }"
        >
          <template v-if="searchTerm?.length" #trailing>
            <UButton
              color="neutral"
              variant="link"
              size="sm"
              icon="i-lucide-circle-x"
              :aria-label="$t('editor.field_panel.clear_search')"
              :title="$t('editor.field_panel.clear_search')"
              @click="searchTerm = ''"
            />
          </template>
        </UInput>
      </div>
    </div>

    <div class="py-2 px-4">
      <p class="text-ink-500 text-[11px] font-semibold uppercase tracking-[0.1em] my-2">
        {{ $t('editor.field_panel.input_fields') }}
      </p>
      <VueDraggable
        :model-value="filteredInputBlocks"
        :group="{ name: 'form-elements', pull: handleDragPull, put: false }"
        class="flex flex-col -mx-2"
        :sort="false"
        :clone="handleInputClone"
        ghost-class="ghost-item"
        item-key="id"
        @start="workingFormStore.draggingNewBlock=true"
        @end="workingFormStore.draggingNewBlock=false"
      >
        <template #default>
          <button
            v-for="(element, index) in filteredInputBlocks"
            :key="element.id || element.name"
            :ref="(el) => setBlockRef(el, index)"
            type="button"
            :data-block-index="index"
            :data-block-type="element.name"
            :aria-label="blockAriaLabel(element)"
            :aria-describedby="element.description ? blockDescriptionId(element) : undefined"
            :class="[
              'flex min-h-11 w-full rounded-lg items-center gap-2.5 px-2 py-2 text-start group cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 sm:min-h-10',
              selectedIndex === index ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'hover:bg-ink-50'
            ]"
            :tabindex="selectedIndex === index ? 0 : -1"
            @click.prevent="addBlock(element.name)"
            @focus="selectedIndex = index"
          >
            <BlockTypeIcon
              :type="element.name"
              :icon="element.icon"
              :bg-class="element.bg_class"
              :text-class="element.text_class"
              :class="element.description ? 'self-start mt-0.5' : ''"
            />
            <div class="w-full min-w-0">
              <p
                class="text-sm"
                :class="selectedIndex === index ? 'font-medium text-brand-800' : 'text-ink-700'"
              >
                {{ element.title }}
              </p>
              <!--
                Input blocks carry a description only where the name hides what
                the respondent can do. A customer asked whether respondents
                could upload a photo or take a selfie, and whether they could
                add a row per child, and did not find either: "קובץ" did not
                read as a photo, and "רשימת פריטים" did not say that the
                respondent adds the rows. Another built a declaration to sign
                out of "טקסט עשיר", which the respondent types into, so its
                description says who writes in it.
              -->
              <p
                v-if="element.description"
                :id="blockDescriptionId(element)"
                class="text-xs text-ink-500 mt-0.5 leading-snug text-pretty"
              >
                {{ element.description }}
              </p>
            </div>
            <ProTag
              v-if="(element.required_feature && blockRestriction(element)?.target_plan !== null) || blockRestriction(element)?.target_plan"
              :feature="element.required_feature"
              :scenario="blockRestriction(element)?.code"
              :plan="blockRestriction(element)?.target_plan"
              :allowed="!blockRestriction(element)"
              :workspace="planWorkspace"
              :interactive="false"
              :class="element.description ? 'self-start' : ''"
            />
            <Icon
              v-if="element.auth_required && !authenticated"
              name="heroicons:lock-closed"
              class="text-ink-400 w-4 h-4 shrink-0"
              :class="element.description ? 'self-start mt-0.5' : ''"
            />
          </button>
          <p
            v-if="searchTerm && filteredInputBlocks.length === 0"
            class="text-ink-500 text-xs px-2 py-1"
          >
            {{ $t('editor.field_panel.no_input_results') }}
          </p>
        </template>
      </VueDraggable>
    </div>
    <div class="px-4 border-t border-ink-100 mb-4">
      <p class="text-ink-500 text-[11px] font-semibold uppercase tracking-[0.1em] my-2">
        {{ $t('editor.field_panel.layout_fields') }}
      </p>
      <VueDraggable
        :model-value="filteredLayoutBlocks"
        :group="{ name: 'form-elements', pull: handleDragPull, put: false }"
        class="flex flex-col -mx-2"
        :sort="false"
        :clone="handleInputClone"
        ghost-class="ghost-item"
        item-key="id"
        @start="workingFormStore.draggingNewBlock=true"
        @end="workingFormStore.draggingNewBlock=false"
      >
        <template #default>
          <button
            v-for="(element, index) in filteredLayoutBlocks"
            :key="element.id || element.name"
            :ref="(el) => setBlockRef(el, filteredInputBlocks.length + index)"
            type="button"
            :data-block-index="filteredInputBlocks.length + index"
            :data-block-type="element.name"
            :aria-label="blockAriaLabel(element)"
            :aria-describedby="element.description ? blockDescriptionId(element) : undefined"
            :class="[
              'flex min-h-11 w-full rounded-lg items-center gap-2.5 px-2 py-2 text-start group cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 sm:min-h-10',
              selectedIndex === (filteredInputBlocks.length + index) ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'hover:bg-ink-50'
            ]"
            :tabindex="selectedIndex === (filteredInputBlocks.length + index) ? 0 : -1"
            @click.prevent="addBlock(element.name)"
            @focus="selectedIndex = filteredInputBlocks.length + index"
          >
            <BlockTypeIcon
              :type="element.name"
              :icon="element.icon"
              :bg-class="element.bg_class"
              :text-class="element.text_class"
              :class="element.description ? 'self-start mt-0.5' : ''"
            />
            <div class="w-full min-w-0">
              <p
                class="text-sm"
                :class="selectedIndex === (filteredInputBlocks.length + index) ? 'font-medium text-brand-800' : 'text-ink-700'"
              >
                {{ element.title }}
              </p>
              <!--
                Only blocks whose name does not explain them carry a description.
                A customer built a four-page form without ever finding the page
                break, because "מעבר עמוד" next to an icon says what the block
                is called, not what it does. "טקסט" says the author writes it
                and the respondent only reads it, which is what tells it apart
                from "טקסט עשיר" above.
              -->
              <p
                v-if="element.description"
                :id="blockDescriptionId(element)"
                class="text-xs text-ink-500 mt-0.5 leading-snug text-pretty"
              >
                {{ element.description }}
              </p>
            </div>
            <ProTag
              v-if="element.required_feature || blockRestriction(element)?.target_plan"
              :feature="element.required_feature"
              :scenario="blockRestriction(element)?.code"
              :plan="blockRestriction(element)?.target_plan"
              :allowed="!blockRestriction(element)"
              :workspace="planWorkspace"
              :interactive="false"
              :class="element.description ? 'self-start' : ''"
            />
            <Icon
              v-if="element.auth_required && !authenticated"
              name="heroicons:lock-closed"
              class="text-ink-400 w-4 h-4 shrink-0"
              :class="element.description ? 'self-start mt-0.5' : ''"
            />
          </button>
          <p
            v-if="searchTerm && filteredLayoutBlocks.length === 0"
            class="text-ink-500 text-xs px-2 py-1"
          >
            {{ $t('editor.field_panel.no_layout_results') }}
          </p>
        </template>
      </VueDraggable>
    </div>
    <!--
      Its own group rather than a fourth layout block. Bot protection is not a
      field the author places — it is a check that guards the submission — and
      the two rules that follow from that (always last, only ever one) are
      exactly what the other two groups do not obey. Grouping it with them would
      promise a drag grip and a position it cannot honour.

      The whole section disappears when a search excludes it, rather than
      leaving a header over a "no results" line: it holds exactly one row, so an
      empty one is three lines of chrome around nothing.
    -->
    <div
      v-if="showBotProtectionBlock"
      class="px-4 border-t border-ink-100 mb-4"
    >
      <p class="text-ink-500 text-[11px] font-semibold uppercase tracking-[0.1em] my-2">
        {{ $t('editor.field_panel.security_fields') }}
      </p>
      <div class="flex flex-col -mx-2">
        <UTooltip
          arrow
          :text="$t('editor.bot_protection.already_added')"
          :disabled="!botProtectionActive"
        >
          <!--
            `aria-disabled`, not `disabled`. A disabled button receives no
            pointer events in any browser, so the tooltip explaining why it is
            unavailable would never open — and it leaves the tab order, so the
            person who most needs that explanation, someone navigating by
            keyboard and screen reader, could not reach it either.
          -->
          <button
            :ref="el => setBlockRef(el, botProtectionIndex)"
            type="button"
            :data-block-type="botProtectionBlock.name"
            :data-block-index="botProtectionIndex"
            data-testid="palette-bot-protection"
            :aria-disabled="botProtectionActive || undefined"
            :tabindex="selectedIndex === botProtectionIndex ? 0 : -1"
            class="flex min-h-11 w-full rounded-lg items-center gap-2.5 px-2 py-2 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 sm:min-h-10"
            :class="[
              botProtectionActive ? 'cursor-default' : 'cursor-pointer',
              selectedIndex === botProtectionIndex
                ? 'bg-brand-50 ring-1 ring-inset ring-brand-200'
                : (botProtectionActive ? '' : 'hover:bg-ink-50'),
            ]"
            @click.prevent="addBotProtection"
            @focus="selectedIndex = botProtectionIndex"
          >
            <BlockTypeIcon
              :type="botProtectionBlock.name"
              class="self-start mt-0.5"
              :class="botProtectionActive ? 'opacity-55' : ''"
            />
            <div class="w-full min-w-0">
              <p
                class="text-sm"
                :class="[
                  selectedIndex === botProtectionIndex ? 'font-medium text-brand-800' : 'text-ink-700',
                  botProtectionActive ? 'opacity-70' : '',
                ]"
              >
                {{ botProtectionBlock.title }}
              </p>
              <p
                class="text-xs text-ink-500 mt-0.5 leading-snug"
                :class="botProtectionActive ? 'opacity-70' : ''"
              >
                {{ botProtectionBlock.description }}
              </p>
            </div>
            <!--
              Said on the row, not only in the tooltip: a dimmed entry with no
              visible reason reads as broken rather than as already done, and a
              tooltip needs a hover a touch user never performs.
            -->
            <span
              v-if="botProtectionActive"
              class="shrink-0 self-start mt-0.5 rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600"
            >{{ $t('editor.bot_protection.added_short') }}</span>
          </button>
        </UTooltip>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useId } from 'vue'
import { VueDraggable } from 'vue-draggable-plus'
import blocksTypes from '~/data/blocks_types.json'
import BlockTypeIcon from '../BlockTypeIcon.vue'
import AiFieldGenerator from './components/AiFieldGenerator.vue'
import { createFieldSearcher } from '~/lib/forms/field-search.js'
import { fieldDir } from '~/lib/bidi.js'
import { botProtectionPaletteBlock, isBotProtectionEnabled, BOT_PROTECTION_TYPE } from '~/lib/forms/bot-protection.js'
import { autoNumberBlockPreset, autoNumberPaletteBlock, AUTO_NUMBER_TYPE } from '~/lib/forms/auto-number-block.js'
import { REPEATER_TYPE } from '~/lib/forms/repeater.js'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag.js'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { blockPlanRestriction } from '~/lib/forms/block-plan-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { offersPaymentBlock } from '~/lib/forms/payments/cardcom-block.js'

const workingFormStore = useWorkingFormStore()
// The store adds "מספר רץ" (by click or drop) only once the palette told it how.
workingFormStore.registerBlockPreset(AUTO_NUMBER_TYPE, autoNumberBlockPreset)
const { logEvent } = useAmplitude()
const { isAuthenticated: authenticated } = useIsAuthenticated()
const { current: workspace } = useCurrentWorkspace()
const { t } = useI18n()
const billingEnabled = useFeatureFlagRef('billing.enabled', false)
const { matrix } = usePlanMatrix()
const planWorkspace = computed(() => formPlanWorkspace(workingFormStore.content, workspace.value))
const blockRestriction = block => billingEnabled.value
  ? blockPlanRestriction(workingFormStore.blockPreset(block.name)?.field ?? block.name, workingFormStore.content, planWorkspace.value, matrix.value)
  : null
const blockAriaLabel = (block) => {
  const restriction = blockRestriction(block)
  return restriction?.target_plan
    ? t('plan_limits.feature_pricing_label', {
      feature: block.title,
      plan: t(`plan_limits.plan_labels.${restriction.target_plan}`),
    })
    : block.title
}
// The label stays the visible title (so voice control can say it); the
// description reaches screen readers as the button's description instead.
const paletteId = useId()
const blockDescriptionId = block => `${paletteId}-${block.name}-description`

function requestBlockUpgrade(restriction) {
  openPlanLimitUpgrade(restriction)
}

let dragUpgradeRequested = false
watch(() => workingFormStore.draggingNewBlock, dragging => {
  if (!dragging) dragUpgradeRequested = false
})

// "מספר רץ" is a preset text field with no `blocks_types.json` record of its own.
const autoNumberBlock = computed(() => autoNumberPaletteBlock(t))
const paletteBlock = type => (type === AUTO_NUMBER_TYPE ? autoNumberBlock.value : blocksTypes[type])

function handleDragPull(_to, _from, element) {
  const block = paletteBlock(element?.dataset.blockType)
  const restriction = block && blockRestriction(block)
  if (!restriction) return 'clone'
  if (!dragUpgradeRequested) {
    dragUpgradeRequested = true
    requestBlockUpgrade(restriction)
  }
  return false
}

const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)
const repeatableGroupsEnabled = useFeatureFlagRef('repeatable_groups', true)

const formStyle = computed(() => workingFormStore.content?.presentation_style || 'classic')
const shouldAutofocusSearch = useBreakpoints(breakpointsTailwind).greaterOrEqual('md')

const allowedBlocks = computed(() => {
  // "מספר רץ" sits beside "מספר", where someone scanning for numbering looks.
  const all = Object.values(blocksTypes).flatMap(block =>
    block.name === 'number' ? [block, autoNumberBlock.value] : [block],
  )
  return all.filter(block => {
    // The payment block charges through the business's own Cardcom terminal
    // where payments are open to this workspace (on Free it shows the lock
    // and sells Lite), or through the deployment's Stripe Connect credentials
    // where those still exist. Offering it anywhere else produces a block
    // that can be placed, configured and published, and then fails at the
    // moment a respondent tries to pay.
    if (block.name === 'payment' && !offersPaymentBlock(planWorkspace.value, paymentsEnabled.value)) {
      return false
    }

    // Repeatable groups depend on a deployment switch. Offering the block
    // where the server will refuse to save it produces a field the author
    // can place and configure and then loses on save. Plan entitlement is a
    // separate, softer gate: the block stays visible and offers an upgrade,
    // because that is a choice the owner can act on.
    if (block.name === REPEATER_TYPE && !repeatableGroupsEnabled.value) {
      return false
    }

    const modes = block.available_in || ['classic', 'focused']
    return modes.includes(formStyle.value)
  })
})

const searchTerm = ref('')

/**
 * Bot protection is offered here but stored as a form setting rather than as an
 * entry in `properties` (see `~/lib/forms/bot-protection`). It joins the search
 * index so it is findable by the words authors actually type — "ספאם",
 * "captcha", "בוטים" — and is then split back out of the two block groups,
 * because it obeys neither of their rules.
 */
const botProtectionBlock = computed(() => botProtectionPaletteBlock(t))
const botProtectionActive = computed(() => isBotProtectionEnabled(workingFormStore.content))

// Alias-aware searcher: matches titles, type names and curated synonyms
// (e.g. "שעה" → תאריך, "cv" → קובץ) with Hebrew-safe normalisation.
const fieldSearcher = computed(() => createFieldSearcher([...allowedBlocks.value, botProtectionBlock.value]))

const filteredBlocks = computed(() => fieldSearcher.value.search(searchTerm.value))

// Split filtered results into input and layout blocks
const filteredInputBlocks = computed(() => {
  return filteredBlocks.value.filter(block => block.name !== BOT_PROTECTION_TYPE && !block.name.startsWith('nf-'))
})

const filteredLayoutBlocks = computed(() => {
  return filteredBlocks.value.filter(block => block.name.startsWith('nf-'))
})

const showBotProtectionBlock = computed(
  () => filteredBlocks.value.some(block => block.name === BOT_PROTECTION_TYPE),
)

// Pinned last in the keyboard order, mirroring where it sits on the form.
const botProtectionIndex = computed(
  () => filteredInputBlocks.value.length + filteredLayoutBlocks.value.length,
)

// Combined flat list of all blocks for keyboard navigation
const allFilteredBlocks = computed(() => {
  return [
    ...filteredInputBlocks.value,
    ...filteredLayoutBlocks.value,
    ...(showBotProtectionBlock.value ? [botProtectionBlock.value] : []),
  ]
})

const selectedIndex = ref(0)
const blockRefsMap = new Map()
const searchInput = ref(null)
const paletteRoot = ref(null)

// The rows are grouped (inputs above layout blocks), so the search's best match
// is not always the top row: "טקסט" ranks the layout block titled "טקסט" first,
// below two inputs that only contain the word, and "הוראות" ranks it above a
// fuzzy hit on the item list. The highlight, and with it Enter, starts there.
const bestMatchIndex = computed(() => allFilteredBlocks.value.indexOf(filteredBlocks.value[0]))

// Reset selection when search changes
watch(allFilteredBlocks, () => {
  selectedIndex.value = bestMatchIndex.value
  blockRefsMap.clear()
  if (selectedIndex.value > 0) {
    nextTick(() => {
      paletteRoot.value?.querySelector(`[data-block-index="${selectedIndex.value}"]`)
        ?.scrollIntoView({ behavior: 'auto', block: 'nearest' })
    })
  }
})

// Re-focus (and select) the search box when the user re-triggers the already
// open add-field sidebar (toolbar "+" / Cmd+B). Driven by a store nonce so
// repeated clicks always refocus, even when the search value is unchanged.
const focusSearchInput = () => {
  nextTick(() => {
    const inputEl = searchInput.value?.$el?.querySelector('input') || searchInput.value?.$el
    if (inputEl && typeof inputEl.focus === 'function') {
      inputEl.focus()
      if (typeof inputEl.select === 'function') inputEl.select()
    }
  })
}

watch(() => workingFormStore.addFieldSearchFocusNonce, () => {
  focusSearchInput()
})

// Set block refs for scrolling
const setBlockRef = (el, index) => {
  if (el) {
    blockRefsMap.set(index, el)
  } else {
    blockRefsMap.delete(index)
  }
}

const focusSelectedBlock = () => {
  nextTick(() => {
    if (selectedIndex.value >= 0) {
      const element = blockRefsMap.get(selectedIndex.value) ||
        paletteRoot.value?.querySelector(`[data-block-index="${selectedIndex.value}"]`)
      
      if (element) {
        element.focus({ preventScroll: true })
        element.scrollIntoView({
          behavior: 'auto',
          block: 'nearest'
        })
      }
    }
  })
}

// Handle keyboard navigation
const handleKeydown = (event) => {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229
    || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return
  }

  // Escape must work even when the search has no results.
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (searchTerm.value) {
      searchTerm.value = ''
      focusSearchInput()
    } else {
      closeSidebar()
    }
    return
  }

  const blockButton = event.target?.closest?.('button[data-block-index]')
  const isSearchInput = event.target?.tagName === 'INPUT'
    && searchInput.value?.$el?.contains(event.target)
  const isRoot = event.target === paletteRoot.value
  if (!blockButton && !isSearchInput && !isRoot) return

  const totalBlocks = allFilteredBlocks.value.length
  if (totalBlocks === 0) return
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
  // Native buttons already turn Enter and Space into a click. Handling Enter
  // again on the palette root used to add the same field twice.
  if (event.key === 'Enter' && blockButton) return

  event.preventDefault()
  event.stopPropagation()

  switch (event.key) {
    case 'ArrowDown':
      selectedIndex.value = isSearchInput ? Math.max(bestMatchIndex.value, 0) : (selectedIndex.value + 1) % totalBlocks
      focusSelectedBlock()
      break
      
    case 'ArrowUp':
      selectedIndex.value = !isSearchInput && selectedIndex.value > 0
        ? selectedIndex.value - 1 
        : totalBlocks - 1
      focusSelectedBlock()
      break
      
    case 'Enter':
      if (selectedIndex.value >= 0 && selectedIndex.value < totalBlocks) {
        const selectedBlock = allFilteredBlocks.value[selectedIndex.value]
        if (selectedBlock) {
          addBlock(selectedBlock.name)
        }
      } else if (totalBlocks > 0) {
        // If no selection, select and add the first block
        selectedIndex.value = 0
        const firstBlock = allFilteredBlocks.value[0]
        if (firstBlock) {
          addBlock(firstBlock.name)
        }
      }
      break
  }
}

const closeSidebar = () => {
  workingFormStore.closeAddFieldSidebar()
}

const addBlock = (type) => {
  // Intercepted before the plan gate: bot protection is a form setting, not an
  // entry in `properties`, so it has no `blocks_types.json` record for
  // `blockRestriction` to read and counts against no field limit.
  if (type === BOT_PROTECTION_TYPE) {
    addBotProtection()
    return
  }
  const restriction = blockRestriction(paletteBlock(type))
  if (restriction) {
    requestBlockUpgrade(restriction)
    return
  }
  const block = workingFormStore.addBlock(type, null, true, planWorkspace.value)
  // Whether owners find the repeatable group on their own. The block type
  // only — never the form, the field name, or anything a respondent typed.
  if (type === 'repeater' && block) logEvent('repeatable_group_added')
}

function addBotProtection() {
  // Already on the form: the row is inert rather than absent, so the author can
  // see the option exists and read why it is unavailable.
  if (botProtectionActive.value) return
  workingFormStore.setBotProtection(true)
  // No settings panel to open in its place — unlike a field, there is nothing
  // to configure — so hand the preview back and let the block itself, newly
  // scrolled into view, be the confirmation.
  closeSidebar()
}

const handleInputClone = (item) => {
  // vue-draggable-plus skips insertion for undefined clones, but not null.
  const restriction = item && blockRestriction(item)
  if (restriction) {
    if (!dragUpgradeRequested) {
      dragUpgradeRequested = true
      requestBlockUpgrade(restriction)
    }
    return
  }

  // vue-draggable-plus can invoke the clone callback with an undefined item
  // (e.g. a ghost/placeholder during a fast drag); guard so it can't crash the
  // editor with "Cannot read properties of undefined (reading 'name')".
  return item?.name
}

workingFormStore.resetBlockForm()
</script>

<style lang="scss" scoped>
.ghost-item {
  grid-column: 1 / -1;
  width: 100%;
  border-radius: var(--radius-md);
  background: var(--color-brand-100);
}

/* Formy MVP: horizontal nudge when the user re-opens the already-open
   add-field sidebar (mirrors the edit-sidebar bounce). Duration stays under
   the store-driven 600ms reset window so the animation always completes. */
.add-field-bounce {
  animation: add-field-nudge 0.5s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}

@keyframes add-field-nudge {
  0% { transform: translateX(0); }
  20% { transform: translateX(-6px); }
  40% { transform: translateX(0); }
  60% { transform: translateX(-3px); }
  80% { transform: translateX(0); }
  90% { transform: translateX(-1px); }
  100% { transform: translateX(0); }
}

@media (prefers-reduced-motion: reduce) {
  .add-field-bounce {
    animation: none;
  }
}
</style>
