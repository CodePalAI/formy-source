<template>
  <div
    ref="root"
    class="library-map"
    :class="{ 'is-lit-mode': litActive, 'is-fit': fit, 'is-sweeping': sweeping }"
    :style="mapStyle"
    role="listbox"
    aria-multiselectable="true"
    :aria-label="t('studio.map.label', { count: formatCount(rows.length), folders: t('studio.answer.group_folders', { count: formatCount(groups.length) }, groups.length) }, rows.length)"
    :aria-describedby="hintId"
    :aria-busy="loading ? 'true' : undefined"
    data-testid="studio-map"
    @keydown="onKeydown"
    @click="onClick"
    @dblclick="onDoubleClick"
    @pointerover="onPointerOver"
    @pointerleave="hideCard"
    @focusin="onFocusIn"
    @focusout="onFocusOut"
  >
    <p :id="hintId" class="sr-only">{{ t('studio.map.hint') }}</p>

    <div v-if="loading" class="map-columns" aria-hidden="true">
      <div v-for="column in skeletonColumns" :key="column" class="map-column">
        <div v-for="block in 3" :key="block" class="map-block">
          <div class="map-block-head"><span class="map-skeleton-label" /></div>
          <div class="map-cells">
            <span v-for="cell in 18 + ((column * 7 + block * 5) % 22)" :key="cell" class="map-cell is-skeleton" />
          </div>
        </div>
      </div>
    </div>

    <div v-else class="map-columns">
      <div v-for="(column, columnIndex) in layout.packed.columns" :key="columnIndex" class="map-column">
        <section
          v-for="group in column"
          :key="group.folder"
          class="map-block"
          role="group"
          :aria-label="t('studio.map.folder_label', { folder: folderName(group.folder), count: formatCount(group.rows.length) }, group.rows.length)"
          :data-folder="group.folder"
          :style="{ '--block-head': `${headOf(group)}px` }"
        >
          <!-- A folder's name selects its forms (or lets them go): one click for a whole folder -->
          <header
            class="map-block-head"
            :class="{ 'is-chosen': chosenFolders.has(group.folder) }"
            :title="`${folderTitle(group.folder)} · ${t('studio.map.select_folder')}`"
            :data-testid="`studio-map-folder-${folderName(group.folder)}`"
          >
            <span class="map-block-name" dir="auto">
              <UIcon v-if="chosenFolders.has(group.folder)" name="i-heroicons-check-circle-solid" class="me-0.5 inline-block h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />{{ folderName(group.folder) }}
            </span>
            <span class="map-block-count" aria-hidden="true">
              <template v-if="litActive && litByFolder[group.folder]">
                <span class="map-block-lit">{{ formatCount(litByFolder[group.folder]) }}</span><span class="map-block-of">/{{ formatCount(group.rows.length) }}</span>
              </template>
              <template v-else>{{ formatCount(group.rows.length) }}</template>
            </span>
          </header>
          <div class="map-cells">
            <div
              v-for="row in group.rows"
              :key="row.id"
              class="map-cell"
              role="option"
              tabindex="-1"
              aria-selected="false"
              :data-id="row.id"
            />
          </div>
        </section>
      </div>
    </div>

    <div
      v-if="card"
      :class="{ 'is-entering': cardEntering }"
      :id="cardId"
      ref="cardEl"
      class="map-card"
      :style="cardStyle"
      data-testid="studio-map-card"
    >
      <DocThumb :src="card.row.thumbnailUrl" :format="card.row.format" size="md" class="shrink-0" />
      <div class="min-w-0 flex-1">
        <p class="line-clamp-2 text-sm font-semibold leading-5 text-ink-900" dir="auto" :title="card.row.title || undefined">{{ card.row.title || t('studio.map.untitled') }}</p>
        <!-- The form's code and printed version on one line, its folder on the next: no separator left at a line's end -->
        <p v-if="card.row.formCode || card.versionLabel" class="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-500" data-testid="studio-map-card-meta">
          <bdi v-if="card.row.formCode" class="tabular-nums">{{ card.row.formCode }}</bdi>
          <template v-if="card.versionLabel">
            <span v-if="card.row.formCode" aria-hidden="true">·</span>
            <span class="whitespace-nowrap">{{ t('studio.map.version', { label: card.versionLabel }) }}</span>
          </template>
        </p>
        <p class="truncate text-xs text-ink-500" :class="{ 'mt-0.5': !card.row.formCode && !card.versionLabel }" dir="auto">{{ folderName(card.row.folder) }}</p>
        <p v-if="card.lit" class="mt-1.5 flex items-center gap-1 text-xs font-medium text-brand-700">
          <UIcon name="i-heroicons-check-circle-solid" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {{ litLabel || t('studio.map.lit') }}
        </p>
        <p v-if="card.snippet" class="map-snippet" dir="auto">
          <template v-for="(segment, index) in card.snippet" :key="index">
            <mark v-if="segment.mark">{{ segment.text }}</mark><span v-else>{{ segment.text }}</span>
          </template>
        </p>
        <p v-if="card.grade" class="mt-1.5 flex items-center gap-1 text-xs font-medium" :class="gradeTone(card.grade)">
          <UIcon :name="gradeIcon(card.grade)" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {{ t(`studio.grades.${card.grade}.label`) }}<template v-if="gradeNote"> · {{ gradeNote }}</template>
        </p>
        <p v-else-if="card.row.status === 'failed' || card.row.status === 'inspecting'" class="mt-1.5 text-xs text-ink-500">
          {{ t(`studio.map.status.${card.row.status}`) }}
        </p>
        <p class="mt-2 text-xs text-ink-500 pointer-coarse:hidden">{{ t('studio.map.card_keys') }}</p>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * The Library Map: every form on one screen, one page-shaped cell per form,
 * in folder blocks packed largest first. Whatever the person is looking at
 * (an answer, a check, an option they hover) lights its cells in place, and
 * a run turns each cell to its grade.
 *
 * Built for 2,000 forms: the cells are plain elements rendered once, and
 * their state is painted by one pass over them that toggles classes, so a
 * light-up costs one loop rather than 2,000 component updates. Keyboard: one
 * focusable cell at a time; arrows move to the nearest cell that way, Home
 * and End to the ends of the folder, Page Up and Down between folders, Space
 * selects (Shift for a range), Enter opens the form.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import DocThumb from '~/components/studio/DocThumb.vue'
import { fitMap, groupByFolder, keepLayout, MAP_METRICS, NO_FOLDER } from '~/lib/studio/map'
import { snippetSegments } from '~/lib/studio/normalize'
import { GRADE_META } from '~/lib/studio/run'
import { count as formatNumberLocal } from '~/lib/studio/format'

// The light-up, folder by folder in the map's order: the last folder starts
// at 150 ms and each page takes 140 ms, so the whole ripple ends within 300 ms.
const RIPPLE_MS = 150
const CARD_DELAY_MS = 90
// A past request's colours sweep in along the same path, four times as wide:
// the last page turns within about a second.
const SWEEP_SCALE = 4
const SWEEP_MS = RIPPLE_MS * SWEEP_SCALE + 260

// The air between folders when the room is short (an answer's column beside the map).
const COMPACT_GAPS = { blockGap: 8, columnGap: 12 }

// A folder's name line, and the lines a long name may take instead of being cut.
const HEAD_LINE_HEIGHT = 15
const HEAD_PAD = 2
const HEAD_MAX_LINES = 3
// The tick before a chosen folder's name, with its margin.
const CHOSEN_MARK = 16
let measureContext = null
/** The map's own face, as the page loaded it, so a name is measured as it will show. */
const fontFamily = ref('Rubik, system-ui, sans-serif')
const fontsReady = ref(0)

/** The width of a text in the map's own type, measured once per text and font. */
const widths = new Map()
function textWidth(text, font) {
  const key = `${font}|${text}`
  if (widths.has(key)) return widths.get(key)
  if (!measureContext && import.meta.client) measureContext = document.createElement('canvas').getContext('2d')
  let width = String(text).length * 7
  if (measureContext) {
    measureContext.font = font
    width = measureContext.measureText(String(text)).width
  }
  widths.set(key, width)
  return width
}

const props = defineProps({
  rows: { type: Array, default: () => [] },
  /** Ids lit by the current answer, check or hovered option; null when nothing is. */
  lit: { type: Object, default: null },
  /** Ids inside the current scope; the rest dim. Null for the whole library. */
  scope: { type: Object, default: null },
  selected: { type: Object, default: () => new Set() },
  /** id → green | yellow | red | unchanged | processing, during and after a run. */
  grades: { type: Object, default: null },
  /**
   * When it changes to a new value, the grades given with it sweep in across
   * the map rather than all at once (a past request opened on the map).
   */
  sweepKey: { type: String, default: null },
  /** Said after a graded page's grade, e.g. "בוטל" for an undone request. */
  gradeNote: { type: String, default: '' },
  /** id → snippets of the current answer, for the card. */
  snippets: { type: Object, default: null },
  /** id → the version printed on a form an answer names, when the index does not carry it. */
  versionLabels: { type: Object, default: null },
  litLabel: { type: String, default: '' },
  loading: { type: Boolean, default: false },
  /** Size the cells so the whole library fits the height it is given. */
  fit: { type: Boolean, default: true },
})

const emit = defineEmits(['toggle', 'select-range', 'select-folder', 'open'])

const { t, locale } = useI18n()
const uid = useId()
const hintId = `studio-map-hint-${uid}`
const cardId = `studio-map-card-${uid}`

const root = ref(null)
const cardEl = ref(null)
const size = ref({ width: 0, height: 0 })

const groups = computed(() => groupByFolder(props.rows))
const rowById = computed(() => new Map(props.rows.map(row => [row.id, row])))

/** The folders whose every form is chosen (before the layout, which measures their tick). */
const chosenFolders = computed(() => {
  const selected = props.selected
  if (!selected?.size) return new Set()
  return new Set(groups.value.filter(group => group.rows.length && group.rows.every(row => selected.has(row.id))).map(group => group.folder))
})

/**
 * The layout the last fit chose, kept while only the room's height changes
 * (an answer a line taller or shorter, a run starting): no folder changes
 * column under the person's eyes. A new width (the side column opening),
 * other folders, or a room much taller fit afresh.
 */
const pinned = ref(null)
const KEEP_GROWTH = 1.15

const groupsKey = computed(() => groups.value.map(group => `${group.folder}:${group.rows.length}`).join('|'))

// Fitted to its height on a desktop; elsewhere the page scrolls, so the
// cells stay small enough to keep the library short on a phone.
const layout = computed(() => {
  // Measured again once the page's fonts have loaded.
  void fontsReady.value
  const width = size.value.width || 900
  const fitting = props.fit && size.value.height > 160
  // Not fitted (below 1280 the page scrolls): small cells keep most of the library in view on a
  // laptop; a phone keeps a touchable 14.
  const base = fitting ? MAP_METRICS : { ...MAP_METRICS, maxCell: width < 640 ? 14 : MAP_METRICS.minCell + 2 }
  const room = { width, height: fitting ? size.value.height : Number.POSITIVE_INFINITY }
  const pin = pinned.value
  if (fitting && pin && pin.width === width && pin.groupsKey === groupsKey.value && pin.fonts === fontsReady.value && room.height <= pin.height * KEEP_GROWTH) {
    const kept = keepLayout(groups.value, room, { ...base, ...pin.metrics, headerFor }, pin)
    if (kept) return { ...kept, gaps: pin.gaps, kept: true }
  }
  // Calm air between the folders whenever the library fits with it; when an
  // answer's column narrows the map, the air tightens before a page would hide.
  const calm = fitMap(groups.value, room, { ...base, headerFor })
  if (!fitting || calm.fits) return { ...calm, gaps: { block: base.blockGap, column: base.columnGap }, metrics: {} }
  const gaps = { block: COMPACT_GAPS.blockGap, column: COMPACT_GAPS.columnGap }
  const compact = fitMap(groups.value, room, { ...base, ...COMPACT_GAPS, headerFor })
  if (compact.fits) return { ...compact, gaps, metrics: { ...COMPACT_GAPS } }
  // Last, a page a pixel narrower, before any of the library would scroll out of view.
  const narrower = { ...COMPACT_GAPS, minCell: base.minCell - 1 }
  const smallest = fitMap(groups.value, room, { ...base, ...narrower, headerFor })
  return smallest.fits ? { ...smallest, gaps, metrics: narrower } : { ...compact, gaps, metrics: { ...COMPACT_GAPS } }
})

watch(layout, (value) => {
  if (value.kept || !props.fit || !(size.value.height > 160) || !value.fits) {
    if (!props.fit) pinned.value = null
    return
  }
  pinned.value = {
    width: size.value.width || 900,
    height: size.value.height,
    groupsKey: groupsKey.value,
    fonts: fontsReady.value,
    columns: value.columns,
    cell: value.cell,
    cellHeight: value.cellHeight,
    gaps: value.gaps,
    metrics: value.metrics ?? {},
    assignment: value.packed.columns.map(column => column.map(group => group.folder)),
  }
}, { immediate: true })

/**
 * A folder's name is read whole: wrapped word by word, as the page will wrap
 * it, beside its count in the column (the fit gives the block that height).
 */
function headerFor(group, columnWidth) {
  const count = formatCount(group.rows.length)
  const family = fontFamily.value
  // Room for the lit count too ("12/40"), so a light-up never re-wraps a name;
  // a few pixels' grace, as a measured line is not always the drawn one.
  const room = columnWidth - textWidth(`${count}/${count}`, `400 12px ${family}`) - 10 - 4
  const lead = chosenFolders.value.has(group.folder) ? CHOSEN_MARK : 0
  const lines = wrappedLines(folderName(group.folder), `500 12.5px ${family}`, room, lead)
  return Math.min(lines, HEAD_MAX_LINES) * HEAD_LINE_HEIGHT + HEAD_PAD
}

/** How many lines a text takes in a width, broken between words, and inside a word too long for a line. */
function wrappedLines(text, font, width, lead = 0) {
  if (width <= 0) return HEAD_MAX_LINES
  const space = textWidth(' ', font)
  let lines = 1
  let line = lead
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const wordWidth = textWidth(word, font)
    if (line > 0 && line + space + wordWidth > width) {
      lines += 1
      line = 0
    }
    line += (line > 0 ? space : 0) + wordWidth
    while (line > width) {
      lines += 1
      line -= width
    }
  }
  return lines
}

function headOf(group) {
  return headerFor(group, layout.value.columnWidth || 160)
}

const skeletonColumns = computed(() => Math.max(1, Math.min(4, layout.value.columns)))

const mapStyle = computed(() => ({
  '--cell-w': `${layout.value.cell}px`,
  '--cell-h': `${layout.value.cellHeight}px`,
  '--per-row': layout.value.perRow,
  '--column-gap': `${layout.value.gaps?.column ?? MAP_METRICS.columnGap}px`,
  '--block-gap': `${layout.value.gaps?.block ?? MAP_METRICS.blockGap}px`,
  '--cell-gap': `${MAP_METRICS.gap}px`,
  '--block-head': `${MAP_METRICS.header}px`,
}))

const litActive = computed(() => Boolean(props.lit))

const litByFolder = computed(() => {
  const counts = {}
  if (!props.lit) return counts
  props.rows.forEach((row) => {
    if (props.lit.has(row.id)) counts[row.folder || NO_FOLDER] = (counts[row.folder || NO_FOLDER] ?? 0) + 1
  })
  return counts
})

function folderName(folder) {
  if (!folder) return t('studio.map.no_folder')
  const parts = String(folder).split('/').filter(Boolean)
  return parts[parts.length - 1] ?? folder
}

function folderTitle(folder) {
  return folder || t('studio.map.no_folder')
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

function gradeIcon(grade) {
  return GRADE_META[grade]?.icon ?? 'i-heroicons-arrow-path'
}

function gradeTone(grade) {
  return { green: 'text-emerald-700', yellow: 'text-amber-800', red: 'text-red-700' }[grade] ?? 'text-ink-600'
}

// --- Painting --------------------------------------------------------------------

let cells = []
const painted = new WeakMap()
// While a past request is about to sweep in, pages are painted bare.
let sweepHold = false
const activeId = ref(null)
let frame = 0

function collectCells() {
  cells = root.value ? [...root.value.querySelectorAll('.map-cell[data-id]')] : []
  if (!activeId.value || !rowById.value.has(activeId.value)) activeId.value = cells[0]?.dataset.id ?? null
}

function gradeOf(id) {
  if (!props.grades) return null
  return typeof props.grades.get === 'function' ? props.grades.get(id) : props.grades[id]
}

function labelFor(row, state) {
  const base = row.formCode
    ? t('studio.map.cell', { code: row.formCode, title: row.title || t('studio.map.untitled') })
    : (row.title || t('studio.map.untitled'))
  const parts = [base]
  if (state.lit) parts.push(props.litLabel || t('studio.map.lit'))
  if (state.grade && state.grade !== 'processing') parts.push(t(`studio.grades.${state.grade}.label`))
  if (state.grade && state.grade !== 'processing' && props.gradeNote) parts.push(props.gradeNote)
  if (state.grade === 'processing') parts.push(t('studio.map.status.processing'))
  if (row.status === 'failed' || row.status === 'inspecting') parts.push(t(`studio.map.status.${row.status}`))
  return parts.join(' · ')
}

function paint() {
  frame = 0
  const lit = props.lit
  const scope = props.scope
  const selected = props.selected
  cells.forEach((el) => {
    const id = el.dataset.id
    const row = rowById.value.get(id)
    if (!row) return
    const state = {
      lit: Boolean(lit?.has(id)),
      dim: Boolean(scope) && !scope.has(id),
      selected: Boolean(selected?.has(id)),
      grade: sweepHold ? null : (gradeOf(id) ?? null),
    }
    let className = 'map-cell'
    if (state.lit) className += ' is-lit'
    if (state.dim) className += ' is-dim'
    if (state.selected) className += ' is-selected'
    // A form still being worked on keeps the light it was asked with, until its grade lands.
    if (state.grade && !(state.grade === 'processing' && state.lit)) className += ` is-${state.grade}`
    if (row.status === 'failed') className += ' is-missing'
    else if (row.status === 'inspecting') className += ' is-processing'

    const label = labelFor(row, state)
    const previous = painted.get(el)
    if (!previous || previous.className !== className) el.className = className
    if (!previous || previous.label !== label) el.setAttribute('aria-label', label)
    if (!previous || previous.selected !== state.selected) el.setAttribute('aria-selected', state.selected ? 'true' : 'false')
    const tabindex = id === activeId.value ? 0 : -1
    if (!previous || previous.tabindex !== tabindex) el.tabIndex = tabindex
    painted.set(el, { className, label, selected: state.selected, tabindex })
  })
}

function schedulePaint() {
  if (frame || !import.meta.client) return
  frame = requestAnimationFrame(paint)
}

/**
 * The light-up runs folder by folder, in the map's own order (the first column
 * from the reading start down, then the next): each folder's pages wait their
 * folder's turn, and the last folder starts at RIPPLE_MS.
 */
function measureRipple() {
  if (!root.value || !cells.length) return
  const blocks = [...root.value.querySelectorAll('.map-block')]
  const last = Math.max(1, blocks.length - 1)
  blocks.forEach((block, index) => {
    block.style.setProperty('--d', `${Math.round((index / last) * RIPPLE_MS)}ms`)
  })
}

function relayout() {
  nextTick(() => {
    collectCells()
    measureRipple()
    paint()
  })
}

watch(() => [props.rows, layout.value.cell, layout.value.columns, props.loading], relayout)

onMounted(() => {
  if (!root.value) return
  fontFamily.value = getComputedStyle(root.value).fontFamily || fontFamily.value
  document.fonts?.ready.then(() => {
    widths.clear()
    fontFamily.value = getComputedStyle(root.value ?? document.body).fontFamily || fontFamily.value
    fontsReady.value += 1
  })
})
watch(() => [props.lit, props.scope, props.selected, props.grades, props.litLabel, locale.value], schedulePaint)

// --- A past request sweeping in -----------------------------------------------------

const sweeping = ref(false)
let sweepTimer = null

/**
 * Each opening of a past request sweeps in, also when its colours are already
 * at hand (a reopened request, a reload): the pages show bare for a frame,
 * then take their colours, each waiting its turn along the ripple's path.
 */
watch(() => props.sweepKey, (key, previous) => {
  clearTimeout(sweepTimer)
  if (!key || key === previous) {
    sweepHold = false
    sweeping.value = false
    return
  }
  sweeping.value = true
  sweepHold = true
  nextTick(() => {
    if (!cells.length) {
      collectCells()
      measureRipple()
    }
    paint()
    requestAnimationFrame(() => requestAnimationFrame(() => {
      sweepHold = false
      paint()
      sweepTimer = setTimeout(() => {
        sweeping.value = false
      }, SWEEP_MS)
    }))
  })
}, { immediate: true })

onBeforeUnmount(() => clearTimeout(sweepTimer))

let observer = null
onMounted(() => {
  observer = new ResizeObserver((entries) => {
    const entry = entries[0]
    if (!entry) return
    const width = Math.round(entry.contentRect.width)
    const height = Math.round(entry.contentRect.height)
    if (width !== size.value.width || Math.abs(height - size.value.height) > 4) size.value = { width, height }
  })
  if (root.value) observer.observe(root.value)
  relayout()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  if (frame) cancelAnimationFrame(frame)
  clearTimeout(cardTimer)
})

// --- Focus, keyboard and selection ------------------------------------------------

function cellFrom(event) {
  return event.target?.closest?.('.map-cell[data-id]') ?? null
}

function focusCell(el, { scroll = true } = {}) {
  if (!el) return
  activeId.value = el.dataset.id
  paint()
  el.focus({ preventScroll: !scroll })
  if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

let anchorId = null

function rangeTo(id) {
  const ids = cells.map(el => el.dataset.id)
  const from = ids.indexOf(anchorId ?? id)
  const to = ids.indexOf(id)
  if (from < 0 || to < 0) return [id]
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1)
}

function toggle(id, { range = false } = {}) {
  if (range && anchorId) {
    emit('select-range', rangeTo(id))
  } else {
    emit('toggle', id)
    anchorId = id
  }
}

/** The nearest cell in a direction, preferring the same row or column. */
function nearest(from, direction) {
  const origin = from.getBoundingClientRect()
  const cx = origin.left + origin.width / 2
  const cy = origin.top + origin.height / 2
  let best = null
  let bestScore = Number.POSITIVE_INFINITY
  cells.forEach((el) => {
    if (el === from) return
    const rect = el.getBoundingClientRect()
    const dx = rect.left + rect.width / 2 - cx
    const dy = rect.top + rect.height / 2 - cy
    let along
    let across
    if (direction === 'left') {
      along = -dx
      across = Math.abs(dy)
    } else if (direction === 'right') {
      along = dx
      across = Math.abs(dy)
    } else if (direction === 'up') {
      along = -dy
      across = Math.abs(dx)
    } else {
      along = dy
      across = Math.abs(dx)
    }
    if (along <= 1) return
    const score = along + across * 3
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  })
  return best
}

function blockCells(el) {
  return [...(el.closest('.map-block')?.querySelectorAll('.map-cell[data-id]') ?? [])]
}

/** A folder's forms, chosen together: the page selects them all, or lets them go when all are chosen. */
function selectFolderOf(block) {
  const ids = [...(block?.querySelectorAll('.map-cell[data-id]') ?? [])].map(el => el.dataset.id)
  if (ids.length) emit('select-folder', ids)
}

function onKeydown(event) {
  const cell = cellFrom(event)
  if (!cell) return
  const key = event.key
  // Ctrl or ⌘ with A: the focused form's whole folder, chosen together.
  if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'a') {
    event.preventDefault()
    selectFolderOf(cell.closest('.map-block'))
    return
  }
  const directions = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

  if (directions[key]) {
    event.preventDefault()
    const target = nearest(cell, directions[key])
    if (target) {
      focusCell(target)
      if (event.shiftKey) emit('select-range', rangeTo(target.dataset.id))
    }
    return
  }
  if (key === 'Home' || key === 'End') {
    event.preventDefault()
    const list = event.ctrlKey || event.metaKey ? cells : blockCells(cell)
    focusCell(key === 'Home' ? list[0] : list[list.length - 1])
    return
  }
  if (key === 'PageDown' || key === 'PageUp') {
    event.preventDefault()
    const blocks = [...root.value.querySelectorAll('.map-block')]
    const index = blocks.indexOf(cell.closest('.map-block'))
    const next = blocks[index + (key === 'PageDown' ? 1 : -1)]
    if (next) focusCell(next.querySelector('.map-cell[data-id]'))
    return
  }
  if (key === ' ' || key === 'Spacebar') {
    event.preventDefault()
    toggle(cell.dataset.id, { range: event.shiftKey })
    return
  }
  if (key === 'Enter') {
    event.preventDefault()
    emit('open', cell.dataset.id)
    return
  }
  // Esc closes the card first; with no card open it is the page's (ניקוי).
  if (key === 'Escape' && card.value) {
    event.preventDefault()
    hideCard()
  }
}

function onClick(event) {
  const head = event.target?.closest?.('.map-block-head')
  if (head) {
    selectFolderOf(head.closest('.map-block'))
    return
  }
  const cell = cellFrom(event)
  if (!cell) return
  focusCell(cell, { scroll: false })
  toggle(cell.dataset.id, { range: event.shiftKey })
}

function onDoubleClick(event) {
  const cell = cellFrom(event)
  if (cell) emit('open', cell.dataset.id)
}

// --- The card: the form under the pointer or the focus ------------------------------

const card = ref(null)
const cardStyle = ref({})
/** The card grows in from its form on a first pointer hover; between forms, and from the keyboard, it is simply there. */
const cardEntering = ref(false)
let cardHiddenAt = 0
let cardTimer = null
let describedCell = null

function showCard(el, { animate = false } = {}) {
  const fresh = !card.value && Date.now() - cardHiddenAt > 300
  const row = rowById.value.get(el.dataset.id)
  if (!row) return
  const lit = Boolean(props.lit?.has(row.id))
  const snippets = lit ? (typeof props.snippets?.get === 'function' ? props.snippets.get(row.id) : props.snippets?.[row.id]) : null
  const grade = gradeOf(row.id)
  card.value = {
    row,
    lit,
    versionLabel: row.versionLabel ?? props.versionLabels?.get?.(row.id) ?? null,
    grade: grade && grade !== 'processing' ? grade : null,
    snippet: snippets?.length ? snippetSegments(snippets[0]) : null,
  }
  cardEntering.value = false
  cardStyle.value = { visibility: 'hidden', top: '0px', left: '0px' }
  nextTick(() => {
    if (!cardEl.value || !el.isConnected) return
    const rect = el.getBoundingClientRect()
    const width = cardEl.value.offsetWidth
    const height = cardEl.value.offsetHeight
    // Within the map's own box, so the card never reaches over the app's sidebar,
    // nor up over the request bar and the cell's own folder name: above the cell
    // only while it stays inside the map, else below it.
    const area = root.value?.getBoundingClientRect()
    const above = rect.top - height - 10
    const ceiling = Math.max(8, area?.top ?? 8)
    const top = above >= ceiling ? above : Math.min(window.innerHeight - height - 8, rect.bottom + 10)
    const minLeft = Math.max(8, area?.left ?? 8)
    const maxLeft = Math.min(window.innerWidth - 8, area?.right ?? window.innerWidth - 8) - width
    const centred = rect.left + rect.width / 2 - width / 2
    const left = maxLeft >= minLeft
      ? Math.min(maxLeft, Math.max(minLeft, centred))
      : Math.min(window.innerWidth - width - 8, Math.max(8, centred))
    // It grows from the form it describes: the cell's middle, at the edge nearest it.
    const originX = Math.round(Math.min(width, Math.max(0, rect.left + rect.width / 2 - left)))
    const originY = above >= ceiling ? height : 0
    cardStyle.value = { top: `${Math.round(top)}px`, left: `${Math.round(left)}px`, transformOrigin: `${originX}px ${originY}px` }
    cardEntering.value = animate && fresh
    describedCell?.removeAttribute('aria-describedby')
    el.setAttribute('aria-describedby', cardId)
    describedCell = el
  })
}

function hideCard() {
  clearTimeout(cardTimer)
  if (card.value) cardHiddenAt = Date.now()
  describedCell?.removeAttribute('aria-describedby')
  describedCell = null
  card.value = null
}

function onPointerOver(event) {
  const cell = cellFrom(event)
  clearTimeout(cardTimer)
  if (!cell) return
  cardTimer = setTimeout(() => showCard(cell, { animate: true }), CARD_DELAY_MS)
}

function onFocusIn(event) {
  const cell = cellFrom(event)
  if (cell) showCard(cell)
}

function onFocusOut(event) {
  if (!root.value?.contains(event.relatedTarget)) hideCard()
}

defineExpose({
  focusFirst: () => focusCell(cells.find(el => el.dataset.id === activeId.value) ?? cells[0]),
})
</script>

<style scoped>
.library-map {
  position: relative;
}

/* Fitted to its frame: the frame's height is the budget, and if even the
   smallest cell cannot fit the library, the map scrolls inside the frame
   rather than spilling past the window. */
.library-map.is-fit {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0.25rem;
  margin: -0.25rem;
}

.map-columns {
  display: flex;
  align-items: flex-start;
  gap: var(--column-gap);
}

.map-column {
  display: flex;
  min-width: 0;
  flex: 1 1 0;
  flex-direction: column;
  gap: var(--block-gap);
}

/* A folder's name, muted and whole: wrapped onto as many lines as it needs (the fit gives it the room). */
.map-block-head {
  display: flex;
  height: var(--block-head);
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.625rem;
  font-size: 0.78125rem;
  line-height: 0.9375rem;
  color: var(--color-ink-600);
}

.map-block-name {
  display: -webkit-box;
  min-width: 0;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  font-weight: 500;
  overflow-wrap: anywhere;
}

.map-block-head {
  cursor: pointer;
}

.map-block-head:hover .map-block-name {
  color: var(--color-ink-900);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.map-block-head.is-chosen .map-block-name {
  color: var(--color-brand-700);
}

.map-block-count {
  flex-shrink: 0;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-500);
}

.map-block-lit {
  font-weight: 600;
  color: var(--color-brand-600);
}

.map-block-of {
  color: var(--color-ink-500);
}

.map-cells {
  display: grid;
  grid-template-columns: repeat(var(--per-row), var(--cell-w));
  gap: var(--cell-gap);
}

/* A form at rest: a flat, light, rounded page, one tone for the whole
   library, so only what is asked or run brings colour. */
.map-cell {
  --cell-color: color-mix(in oklab, var(--color-ink-200) 78%, var(--color-white));
  position: relative;
  width: var(--cell-w);
  height: var(--cell-h);
  border-radius: 2px;
  background-color: var(--cell-color);
  cursor: pointer;
  transition: background-color 140ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease-out;
  outline: none;
}

.map-cell:hover {
  --cell-color: var(--color-ink-300);
}

.map-cell:active {
  transform: scale(0.97);
}

.map-cell.is-lit {
  --cell-color: var(--color-brand-500);
  transition-delay: var(--d, 0ms);
}

.map-cell.is-lit:hover {
  --cell-color: var(--color-brand-600);
}

.map-cell.is-dim {
  opacity: 0.32;
}

.map-cell.is-green { --cell-color: var(--color-emerald-500, #10b981); }
.map-cell.is-yellow { --cell-color: var(--color-amber-400, #fbbf24); }
.map-cell.is-red { --cell-color: var(--color-red-500, #ef4444); }

/* Left as it was: a blank page with a firm outline (5.4:1), unlike a page with no preview. */
.map-cell.is-unchanged {
  --cell-color: var(--color-white, #fff);
  box-shadow: inset 0 0 0 1.5px var(--color-ink-500);
}

/* A past request's colours arrive along the ripple's path, four times as wide (SWEEP_SCALE). */
.library-map.is-sweeping .map-cell {
  transition: background-color 260ms cubic-bezier(0.23, 1, 0.32, 1), box-shadow 260ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease-out;
  transition-delay: calc(var(--d, 0ms) * 4);
}

.map-cell.is-processing {
  --cell-color: var(--color-ink-300);
}

.map-cell.is-missing {
  --cell-color: transparent;
  box-shadow: inset 0 0 0 1px var(--color-ink-300);
  background-image: repeating-linear-gradient(135deg, var(--color-ink-200) 0 1px, transparent 1px 3px);
}

/* Chosen by the person: a hairline inside the page, never a heavy ring; light
   on a lit or graded page, dark on a resting or amber one. Focus stays the
   outer brand ring below, so the two never read alike. */
.map-cell.is-selected {
  box-shadow: inset 0 0 0 1px var(--color-ink-800);
}

.map-cell.is-selected.is-lit,
.map-cell.is-selected.is-green,
.map-cell.is-selected.is-red {
  box-shadow: inset 0 0 0 1.5px var(--color-white, #fff);
}

.map-cell:focus-visible {
  z-index: 1;
  box-shadow: 0 0 0 1.5px var(--color-white, #fff), 0 0 0 3.5px var(--color-brand-500);
}

.map-cell.is-skeleton {
  --cell-color: var(--color-ink-100);
  cursor: default;
}

.map-skeleton-label {
  display: block;
  height: 0.5rem;
  width: 5rem;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

/* Grown from its form on a first hover (150 ms, from just under full size); otherwise simply there. */
.map-card.is-entering {
  animation: map-card-in 150ms ease-out both;
}

@keyframes map-card-in {
  from {
    opacity: 0;
    transform: scale(0.97);
  }
}

.map-card {
  position: fixed;
  z-index: 60;
  display: flex;
  width: 17.5rem;
  gap: 0.75rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-200);
  background: var(--color-white, #fff);
  padding: 0.75rem;
  box-shadow: var(--shadow-lg);
  pointer-events: none;
}

.map-snippet {
  margin-top: 0.375rem;
  display: -webkit-box;
  overflow: hidden;
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-ink-700);
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}

.map-snippet mark {
  border-radius: var(--ui-radius);
  background: var(--color-brand-100);
  padding-inline: 1px;
  color: var(--color-brand-800, #1f3a85);
}

@media (prefers-reduced-motion: reduce) {
  .map-cell,
  .map-cell.is-lit,
  .library-map.is-sweeping .map-cell {
    transition: none;
  }

  .map-cell:active {
    transform: none;
  }

  .map-card.is-entering {
    animation: none;
  }
}
</style>
