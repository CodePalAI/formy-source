<template>
  <div class="template-stage flex flex-col items-center gap-3" data-testid="studio-template-stage">
    <p v-if="correctable" :id="keysId" class="sr-only">{{ t('studio.templates.correct.area_keys') }}</p>
    <!-- On a phone the page is the screen's width and its parts small: a zoom, to choose one precisely.
         Zoomed, the page is two or three screens tall, so the zoom stays in reach as it scrolls. -->
    <div v-if="zoomable" class="stage-zoom" :class="{ 'is-sticky': zoomed }" role="group" :aria-label="t('studio.templates.builder.zoom')" data-testid="studio-template-zoom">
      <button type="button" class="zoom-button" :disabled="zoomIndex === 0" :aria-label="t('studio.templates.builder.zoom_out')" data-testid="studio-template-zoom-out" @click="setZoom(zoomIndex - 1)">
        <UIcon name="i-heroicons-minus" class="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" class="zoom-value" :aria-label="t('studio.templates.builder.zoom_fit', { value: zoomPercent })" :title="t('studio.templates.builder.zoom_fit', { value: zoomPercent })" data-testid="studio-template-zoom-fit" @click="setZoom(0)">
        {{ `${zoomPercent}%` }}
      </button>
      <button type="button" class="zoom-button" :disabled="zoomIndex === ZOOMS.length - 1" :aria-label="t('studio.templates.builder.zoom_in')" data-testid="studio-template-zoom-in" @click="setZoom(zoomIndex + 1)">
        <UIcon name="i-heroicons-plus" class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
    <div
      ref="scroller"
      class="stage-scroller"
      :class="{ 'is-zoomed': zoomed }"
      :style="zoomed ? { '--zoom': ZOOMS[zoomIndex] } : undefined"
      data-testid="studio-template-stage-pages"
    >
      <figure
        v-for="page in pages"
        :key="page.page"
        class="stage-page w-full"
        :class="{ 'has-gutter': showParts && gutter, 'is-large': large }"
        :style="fitOffset ? { '--fit-offset': fitOffset } : undefined"
        :data-testid="`studio-template-page-${page.page}`"
      >
        <figcaption v-if="pages.length > 1" class="mb-2 text-xs font-medium text-ink-500">
          {{ t('studio.templates.page_label', { page: page.page }) }}
        </figcaption>

        <div :ref="el => observe(el, page.page)" class="page-frame relative">
          <img
            :src="page.url"
            :width="page.width || undefined"
            :height="page.height || undefined"
            :alt="alt"
            class="block h-auto w-full rounded-sm bg-white shadow-[0_18px_45px_rgba(37,37,47,0.14)] ring-1 ring-ink-200/80"
            decoding="async"
          >

          <template v-if="showParts && correctable">
            <!-- The file's own header and footer: outlined and named, kept exactly as they are, no choice to make -->
            <span
              v-for="part in pageParts(page.page).filter(entry => !takesRole(entry))"
              :key="`kept-${part.id}`"
              class="part-box is-part is-kept is-fixed"
              :class="{ 'is-lit': highlight === part.kind, 'is-over-letterhead': part.kind === 'header' && letterheadOutline(parts, page.page)?.underHeader }"
              :style="boxStyle(part.box)"
              :data-kind="part.kind"
              :data-testid="`studio-template-part-${part.id}`"
              aria-hidden="true"
            />
            <!-- The organisation's logo and details at the top of the body: one outline, wide enough for all of it -->
            <span
              v-if="letterheadOutline(parts, page.page)"
              class="part-box letterhead-outline"
              :class="{
                'is-lit': highlight === 'letterhead' || letterheadOutline(parts, page.page).partIds.includes(openPart),
                'is-under-header': letterheadOutline(parts, page.page).underHeader,
                'is-above-part': letterheadOutline(parts, page.page).abovePart,
              }"
              :style="boxStyle(letterheadOutline(parts, page.page).box)"
              :data-testid="`studio-template-letterhead-${page.page}`"
              aria-hidden="true"
            />
            <!-- Every other block read from the file: what it is, said or changed with one click on it -->
            <UPopover
              v-for="part in pageParts(page.page).filter(takesRole)"
              :key="`part-${part.id}`"
              :open="openPart === part.id"
              :content="{ side: 'bottom', align: 'center', sideOffset: 6, collisionPadding: 12 }"
              @update:open="value => $emit('open-part', value ? part.id : null)"
            >
              <button
                type="button"
                class="part-box is-part"
                :class="{
                  'is-lit': highlight === shownKind(part) || openPart === part.id,
                  'is-ignored': part.kind === 'ignore',
                  'is-covered': coveredIds.has(part.id),
                  'is-kept': ['header', 'footer', 'declaration', 'signatures'].includes(part.kind) || part.letterhead,
                  'is-kept-in-area': keptInAreaIds.has(part.id) && part.kind !== 'ignore',
                  'is-letterhead': part.letterhead,
                }"
                :style="boxStyle(part.box)"
                :disabled="!selectable"
                :aria-label="t('studio.templates.correct.part_aria', { kind: kindLabel(shownKind(part)) })"
                :data-kind="part.kind"
                :data-testid="`studio-template-part-${part.id}`"
                @pointerenter="$emit('highlight', shownKind(part))"
                @pointerleave="$emit('highlight', null)"
                @focus="$emit('highlight', shownKind(part))"
                @blur="$emit('highlight', null)"
              >
                <!-- Under the area, the area says it: the chip is for a block left out elsewhere -->
                <span v-if="part.kind === 'ignore' && !coveredIds.has(part.id)" class="ignored-chip" aria-hidden="true">{{ t('studio.templates.correct.ignored_chip') }}</span>
                <!-- Inside the frame, a part that follows the form says so, drawn over the frame: the form comes before it -->
                <!-- A part left out (the engine removes it) says «לא ייכלל» alone, never «אחרי הטופס» -->
                <span v-if="keptInAreaIds.has(part.id) && part.kind !== 'ignore'" class="kept-chip" aria-hidden="true">{{ t('studio.templates.correct.after_form_chip') }}</span>
              </button>
              <template #content>
                <div class="role-panel" :data-testid="`studio-template-roles-${part.id}`">
                  <p class="role-title">{{ t('studio.templates.correct.roles_title') }}</p>
                  <div class="role-options" role="radiogroup" :aria-label="t('studio.templates.correct.roles_title')">
                    <button
                      v-for="kind in rolesFor(part)"
                      :key="kind"
                      type="button"
                      role="radio"
                      class="role-option"
                      :aria-checked="part.kind === kind || (kind === 'fixed_text' && part.kind === 'title')"
                      :data-testid="`studio-template-role-${kind}`"
                      @click="$emit('role', { part, kind })"
                    >
                      <UIcon :name="ROLE_ICONS[kind]" class="h-4 w-4 shrink-0" aria-hidden="true" />
                      {{ t(`studio.templates.correct.roles.${kind}`) }}
                    </button>
                  </div>
                  <!-- A mark kept but not yet acted on (the header or footer, until the engine does it cleanly) -->
                  <p v-if="part.applied === false" class="mt-2 text-xs leading-5 text-ink-600 text-pretty" data-testid="studio-template-role-not-applied">{{ t('studio.templates.correct.role_not_applied') }}</p>
                  <button
                    v-if="!['header', 'footer'].includes(part.kind)"
                    type="button"
                    class="role-place"
                    data-testid="studio-template-role-place"
                    @click="$emit('place', part)"
                  >
                    <UIcon name="i-heroicons-arrows-pointing-in" class="h-4 w-4 shrink-0" aria-hidden="true" />
                    {{ t('studio.templates.correct.place_here') }}
                  </button>
                  <button
                    v-if="part.kindSource === 'person' && part.engineKind !== part.kind && ROLE_KINDS.includes(part.engineKind)"
                    type="button"
                    class="role-back"
                    data-testid="studio-template-role-back"
                    @click="$emit('role', { part, kind: part.engineKind })"
                  >
                    {{ t('studio.templates.correct.back_to_read', { kind: kindLabel(part.engineKind) }) }}
                  </button>
                </div>
              </template>
            </UPopover>

            <!-- Where the form goes: from the frame's top, moved by its name or its top edge, on to the footer -->
            <div
              v-if="liveRegion && liveRegion.page === page.page && liveShape === 'box'"
              class="area-box"
              :class="{ 'is-lit': highlight === 'region', 'is-dragging': Boolean(drag) }"
              :style="boxStyle(liveRegion.box)"
              data-testid="studio-template-region"
              data-shape="box"
            />
            <!-- Its name and top edge, a layer of their own: above a kept declaration or signatures drawn over the frame.
                 Not while a new frame is being marked: the drag there draws the new one, never moves the old -->
            <div
              v-if="liveRegion && liveRegion.page === page.page && liveShape === 'box' && !marking"
              class="area-controls"
              :class="{ 'is-dragging': Boolean(drag) }"
              :style="boxStyle(liveRegion.box)"
            >
              <button
                type="button"
                class="area-label"
                :style="labelStyle"
                :disabled="!selectable"
                :aria-label="t(pageHasFooter(parts, page.page) ? 'studio.templates.correct.area_aria' : 'studio.templates.correct.area_aria_end', { top: Math.round(liveRegion.box.y * 100) })"
                :aria-describedby="keysId"
                data-testid="studio-template-area-move"
                @pointerdown="startDrag($event, page.page, 'move')"
                @keydown="onAreaKey($event, page.page)"
              >
                <UIcon name="i-heroicons-arrows-up-down" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {{ regionLabel || t('studio.templates.region_label') }}
              </button>
              <!-- Only the top moves: the engine writes the form from there on to the footer -->
              <span class="area-handle is-top" aria-hidden="true" data-testid="studio-template-area-top" @pointerdown="startDrag($event, page.page, 'top')" />
            </div>
            <!-- A place between two blocks: a line, never drawn for a frame (marking one or not) -->
            <span
              v-if="liveRegion && liveRegion.page === page.page && liveShape !== 'box'"
              class="region-gap"
              :class="{ 'is-lit': highlight === 'region' }"
              :style="gapStyle(liveRegion.box)"
              data-testid="studio-template-region"
              data-shape="line"
              aria-hidden="true"
            >
              <span class="gap-caret ltr:-scale-x-100" />
              <span class="gap-bar" />
            </span>

            <!-- Marking the area: a drag on the page draws it (a finger too) -->
            <div
              v-if="marking"
              class="draw-layer is-marking"
              :data-testid="`studio-template-draw-${page.page}`"
              @pointerdown="startDraw($event, page.page, true)"
              @pointermove="moveDraw"
              @pointerup="endDraw"
              @pointercancel="cancelDraw"
              @lostpointercapture="cancelDraw"
            >
              <span v-if="draft && draft.page === page.page" class="draft-box" :style="boxStyle(draft.box)" aria-hidden="true" />
              <span v-if="!draft && page.page === firstPage" class="draw-hint" aria-hidden="true">
                <UIcon name="i-heroicons-cursor-arrow-rays" class="h-3.5 w-3.5 shrink-0" />
                {{ t('studio.templates.correct.draw_hint') }}
              </span>
            </div>

            <ol v-if="gutter" class="gutter" aria-hidden="true">
              <li
                v-for="label in gutterLabels(page.page)"
                :key="label.key"
                :ref="el => keepLabel(el, page.page, label.key)"
                class="gutter-label"
                :class="{ 'is-region': label.kind === 'region', 'is-lit': highlight === label.kind }"
                :style="{ top: `${label.top}px`, '--leader': `${label.leader}px` }"
                @pointerenter="$emit('highlight', label.kind)"
                @pointerleave="$emit('highlight', null)"
              >
                <UIcon v-if="label.kind === 'region'" name="i-heroicons-sparkles" class="h-3.5 w-3.5 shrink-0" />
                <span>{{ label.text }}</span>
              </li>
            </ol>
          </template>

          <template v-else-if="showParts">
            <!-- The file's own header and footer: outlined, named beside the page, not clickable -->
            <span
              v-for="group in keptGroups(page.page)"
              :key="`kept-${group.key}`"
              class="part-box is-kept"
              :class="{ 'is-lit': highlight === group.kind }"
              :style="boxStyle(group.box)"
              :data-testid="`studio-template-part-${group.key}`"
              aria-hidden="true"
            />

            <!-- Where the content goes: a marked gap between blocks ("it starts here"), or the box it fills (the marker, or one drawn) -->
            <span
              v-if="region && region.page === page.page && shape === 'line'"
              class="region-gap"
              :class="{ 'is-lit': highlight === 'region' }"
              :style="gapStyle(region.box)"
              data-testid="studio-template-region"
              data-shape="line"
              aria-hidden="true"
            >
              <span class="gap-caret ltr:-scale-x-100" />
              <span class="gap-bar" />
            </span>
            <span
              v-else-if="region && region.page === page.page"
              class="region-box"
              :class="{ 'is-lit': highlight === 'region' }"
              :style="boxStyle(region.box)"
              data-testid="studio-template-region"
              data-shape="box"
              aria-hidden="true"
            />

            <!-- No parts read from the file: a region is drawn, by dragging on the page -->
            <div
              v-if="drawable"
              class="draw-layer"
              :data-testid="`studio-template-draw-${page.page}`"
              @pointerdown="startDraw($event, page.page)"
              @pointermove="moveDraw"
              @pointerup="endDraw"
              @pointercancel="cancelDraw"
              @lostpointercapture="cancelDraw"
            >
              <span v-if="draft && draft.page === page.page" class="draft-box" :style="boxStyle(draft.box)" aria-hidden="true" />
              <span v-if="!region && !draft" class="draw-hint" aria-hidden="true">
                <UIcon name="i-heroicons-cursor-arrow-rays" class="h-3.5 w-3.5 shrink-0" />
                {{ t('studio.templates.draw_hint') }}
              </span>
            </div>

            <!-- Every block of the body: the content moves to just before it (or into the marker) with a click or Enter -->
            <button
              v-for="hit in targetHits(page.page)"
              :key="`target-${hit.part.id}`"
              type="button"
              class="part-box is-target"
              :class="{ 'is-current': hit.part.id === currentId, 'is-lit': highlight === hit.part.kind }"
              :style="boxStyle(hit.box)"
              :disabled="!selectable"
              :aria-current="hit.part.id === currentId ? 'true' : undefined"
              :aria-label="hit.part.id === currentId ? (shape === 'line' ? t('studio.templates.region_label_line') : t('studio.templates.region_label')) : (hit.part.kind === 'placeholder' ? t('studio.templates.region_pick_marker') : t('studio.templates.region_pick', { label: partLabel(hit.part) }))"
              :data-testid="`studio-template-target-${hit.part.id}`"
              @click="hit.part.id === currentId || $emit('pick', hit.part)"
              @pointerenter="$emit('highlight', hit.part.kind)"
              @pointerleave="$emit('highlight', null)"
              @focus="$emit('highlight', hit.part.kind)"
              @blur="$emit('highlight', null)"
            >
              <span class="block-outline" :style="innerStyle(hit)" aria-hidden="true" />
              <span v-if="hit.part.id !== currentId && hit.part.kind !== 'placeholder'" class="insert-preview" :style="{ top: innerStyle(hit).top }" aria-hidden="true" />
              <span v-if="hit.part.id !== currentId" class="target-chip" aria-hidden="true">
                <UIcon name="i-heroicons-arrows-pointing-in" class="h-3.5 w-3.5 shrink-0" />
                {{ hit.part.kind === 'placeholder' ? t('studio.templates.region_move_here') : t('studio.templates.region_before_here') }}
              </span>
            </button>

            <!-- Beside the page: each run of parts named level with it, never over its text -->
            <ol v-if="gutter" class="gutter" aria-hidden="true">
              <li
                v-for="label in gutterLabels(page.page)"
                :key="label.key"
                :ref="el => keepLabel(el, page.page, label.key)"
                class="gutter-label"
                :class="{ 'is-region': label.kind === 'region', 'is-lit': highlight === label.kind }"
                :style="{ top: `${label.top}px`, '--leader': `${label.leader}px` }"
                @pointerenter="$emit('highlight', label.kind)"
                @pointerleave="$emit('highlight', null)"
              >
                <UIcon v-if="label.kind === 'region'" name="i-heroicons-sparkles" class="h-3.5 w-3.5 shrink-0" />
                <span>{{ label.text }}</span>
              </li>
            </ol>
          </template>
        </div>
      </figure>
    </div>
  </div>
</template>

<script setup>
/**
 * A template's pages as the stage, read the way the engine reads the file:
 * runs of blocks outlined and named beside the page (never over its text),
 * and where the content goes. The engine inserts the content between blocks
 * (a line), or writes it in place of the marker paragraph (a box); kept
 * text is never overwritten. Any block of the body takes the content just
 * before it (`pick`); the header and footer are the file's own. Pointing at
 * a run, or at its name in the legend (`highlight`), lights it here.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, reactive, ref, useId } from 'vue'
import { MIN_AREA_H, ROLE_KINDS, boxBetween, clampArea, currentPartId, hitBoxes, insertionY, isContentTarget, keptInArea, leaderOffset, letterheadOutline, pageHasFooter, partGroups, regionShape, sameRegion, stackLabels } from '~/lib/studio/templates'

const ROLE_ICONS = {
  header: 'i-heroicons-bars-arrow-up',
  footer: 'i-heroicons-bars-arrow-down',
  declaration: 'i-heroicons-document-check',
  signatures: 'i-heroicons-pencil',
  fixed_text: 'i-heroicons-lock-closed',
  ignore: 'i-heroicons-eye-slash',
}

const props = defineProps({
  pages: { type: Array, default: () => [] },
  parts: { type: Array, default: () => [] },
  region: { type: Object, default: null },
  /** The part the content is at, when chosen as a part (else read from the region). */
  currentPart: { type: String, default: null },
  /** A kind of part (or 'region') lit from outside: the legend beside the page. */
  highlight: { type: String, default: null },
  /** Parts and region drawn over the pages; off for a plain page (a sample form, a preview). */
  showParts: { type: Boolean, default: true },
  selectable: { type: Boolean, default: true },
  /** No parts to choose from: the content's region is drawn on the page (`draw`). */
  drawable: { type: Boolean, default: false },
  /** The names beside the page; off where a line under it says what the frame is. */
  gutter: { type: Boolean, default: true },
  /** How much of the window's height is taken above and below the page (it fits the rest). */
  fitOffset: { type: String, default: '' },
  /** The content's place named otherwise (the sample form: «התוכן שכתבנו»). */
  regionLabel: { type: String, default: '' },
  /** Larger pages, for the enlarged view. */
  large: { type: Boolean, default: false },
  alt: { type: String, default: '' },
  /**
   * The correction layer (R4): every block says what it is and changes with
   * one click (`role`, `place`); the content's area moves and resizes on the
   * page (`area`). Off, the page offers the body's blocks only (`pick`).
   */
  correctable: { type: Boolean, default: false },
  /** A drag on the page draws the content's area (`draw`), a finger included. */
  marking: { type: Boolean, default: false },
  /** On a phone, a zoom over the pages, to choose a small part precisely (the page being corrected). */
  zoomable: { type: Boolean, default: false },
  /** A letterhead: what the file has after its declaration and signatures follows the form too (a whole form's is written over). */
  trailingKept: { type: Boolean, default: true },
  /** The blocks the content's area writes over. */
  covered: { type: Array, default: () => [] },
  /** The block whose roles are open. */
  openPart: { type: String, default: null },
  /**
   * The engine leaves blocks out and prints body blocks as the header or
   * footer. Off, those roles are not offered: a role that changes nothing
   * is never a choice.
   */
  frameRoles: { type: Boolean, default: true },
})

const emit = defineEmits(['pick', 'draw', 'highlight', 'role', 'place', 'area', 'area-step', 'open-part'])

const { t } = useI18n()

const shape = computed(() => regionShape(props.region))
/** An insertion's marker, in the white space above the block the content goes before. */
const markerY = computed(() => (shape.value === 'line' ? insertionY(props.region, props.parts) : null))
const currentId = computed(() => currentPartId(props.parts, props.region, props.currentPart))

/** The marker the content replaces: shown by the content's own box, so neither outlined nor offered. */
function replaced(part) {
  return shape.value === 'box' && props.region?.page === part.page && sameRegion({ page: part.page, box: part.box }, props.region)
}

function keptGroups(page) {
  return partGroups(props.parts, page, props.region).filter(group => !isContentTarget({ kind: group.kind }))
}

function targetHits(page) {
  return hitBoxes(props.parts.filter(part => part.page === page && isContentTarget(part) && !replaced(part)))
}

/** A page's blocks, top to bottom, the marker the area replaces left to the area. */
function pageParts(page) {
  return props.parts.filter(part => part.page === page && !replaced(part)).sort((a, b) => a.box.y - b.box.y)
}

const coveredIds = computed(() => new Set(props.covered.map(part => (typeof part === 'string' ? part : part.id))))
// The page enlarged is a second stage: its keys' description needs its own id
const keysId = `studio-template-area-keys-${useId()}`
const firstPage = computed(() => props.pages[0]?.page ?? 1)

function kindLabel(kind) {
  return t(`studio.templates.part_kinds.${kind}`)
}

/** What a block is said to be on the page: the organisation's logo and details at the top of a body are named so, apart from its text. */
function shownKind(part) {
  return part.letterhead ? 'letterhead' : part.kind
}

/**
 * The roles offered for a block: exactly the ones the API names for it
 * (none for the file's own header and footer), and the role it already has
 * though the API does not apply it yet, shown chosen so it can be changed.
 * With no word from the API, never the header or footer: a body block moved
 * into the file's own band is drawn over it.
 */
function rolesFor(part) {
  if (Array.isArray(part.roles)) {
    if (!part.roles.length) return []
    return ROLE_KINDS.filter(kind => part.roles.includes(kind) || kind === part.kind)
  }
  if (['header', 'footer'].includes(part.engineKind)) return []
  return ROLE_KINDS.filter(kind => !['header', 'footer'].includes(kind) && (props.frameRoles || kind !== 'ignore'))
}

/** A block that takes a role: the file's own header and footer stay as they are, and take none. */
function takesRole(part) {
  return rolesFor(part).length > 0
}

// --- The content's area, moved and resized on the page ----------------------------

/** The area while it is dragged (the page's own copy), else the region as given. */
const drag = ref(null)
const liveRegion = computed(() => (drag.value ? { page: drag.value.page, box: drag.value.box } : props.region))
const liveShape = computed(() => regionShape(liveRegion.value))

// --- The zoom on a phone ------------------------------------------------------------------

const ZOOMS = [1, 1.5, 2, 3]
const zoomIndex = ref(0)
const scroller = ref(null)
const zoomed = computed(() => props.zoomable && zoomIndex.value > 0)
const zoomPercent = computed(() => Math.round(ZOOMS[zoomIndex.value] * 100))

/**
 * A new zoom, with what was in the middle of the view kept there: sideways in
 * the pages' own box, and down the page in the window, under which a zoomed
 * page grows (1.5 to 3 times as tall) or shrinks.
 */
function setZoom(index) {
  const next = Math.min(ZOOMS.length - 1, Math.max(0, index))
  const el = scroller.value
  const rtl = el ? getComputedStyle(el).direction === 'rtl' : false
  const middle = el && el.scrollWidth ? (Math.abs(el.scrollLeft) + el.clientWidth / 2) / el.scrollWidth : 0.5
  const held = el ? pointInView(el) : null
  zoomIndex.value = next
  nextTick(() => {
    const view = scroller.value
    if (!view) return
    const start = Math.max(0, middle * view.scrollWidth - view.clientWidth / 2)
    view.scrollLeft = rtl ? -start : start
    if (held) keepInView(view, held)
  })
}

/** The point in the middle of the pages' visible part: which page, and how far down it (0..1). Null when none is in view. */
function pointInView(el) {
  const { top, bottom } = el.getBoundingClientRect()
  const from = Math.max(top, 0)
  const to = Math.min(bottom, window.innerHeight)
  if (!(to > from)) return null
  const y = (from + to) / 2
  const pages = stagePages(el)
  const index = pages.findIndex(page => page.getBoundingClientRect().bottom >= y)
  if (index < 0) return null
  const page = pages[index].getBoundingClientRect()
  return { index, y, down: page.height ? Math.min(1, Math.max(0, (y - page.top) / page.height)) : 0 }
}

/** The window scrolled so that point is back where it was on the screen. */
function keepInView(el, held) {
  const page = stagePages(el)[held.index]?.getBoundingClientRect()
  if (!page) return
  const by = page.top + held.down * page.height - held.y
  if (Math.abs(by) >= 1) window.scrollBy(0, by)
}

function stagePages(el) {
  return [...el.children].filter(child => child.tagName === 'FIGURE')
}

const keptInAreaIds = computed(() => new Set(keptInArea(props.parts, liveRegion.value, { trailing: props.trailingKept }).map(part => part.id)))

/**
 * The frame's name, clear of what follows the form inside it: in the first
 * free stretch under the last of them, else at the frame's top. Its top edge
 * (the handle) stays where the form starts.
 */
const labelStyle = computed(() => {
  const area = liveRegion.value
  if (!area?.box || !keptInAreaIds.value.size) return null
  const kept = props.parts.filter(part => keptInAreaIds.value.has(part.id) && part.page === area.page && part.box)
  if (!kept.length) return null
  const lastBottom = Math.max(...kept.map(part => part.box.y + part.box.h))
  if (area.box.y + area.box.h - lastBottom < 0.04) return null
  return { top: `calc(${(((lastBottom - area.box.y) / area.box.h) * 100).toFixed(3)}% + 6px)` }
})
const frames = new Map()

function startDrag(event, page, edge) {
  if (props.marking || !props.selectable || event.button > 0 || !props.region?.box) return
  const frame = event.currentTarget.closest('.page-frame')
  if (!frame) return
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.setPointerCapture?.(event.pointerId)
  frames.set(page, frame)
  drag.value = { page, edge, startY: event.clientY, origin: { ...props.region.box }, box: { ...props.region.box } }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd, { once: true })
  window.addEventListener('pointercancel', onDragCancel, { once: true })
}

function onDragMove(event) {
  const current = drag.value
  if (!current) return
  const height = frames.get(current.page)?.getBoundingClientRect().height || 1
  const dy = (event.clientY - current.startY) / height
  const { origin } = current
  // The frame's bottom is the footer, always: its name and its top edge both move where the form starts
  const bottom = origin.y + origin.h
  const top = Math.min(bottom - MIN_AREA_H * 1.5, Math.max(0, origin.y + dy))
  drag.value = { ...current, box: clampArea({ ...origin, y: top, h: bottom - top }) }
}

function stopListening() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragCancel)
}

function onDragEnd() {
  const current = drag.value
  stopListening()
  drag.value = null
  if (current && !sameRegion({ page: current.page, box: current.box }, { page: current.page, box: current.origin })) {
    emit('area', { page: current.page, box: current.box })
  }
}

function onDragCancel() {
  stopListening()
  drag.value = null
}

onBeforeUnmount(stopListening)

/** From the keyboard: ↑ ↓ move where the form starts to the previous or next place it can. */
function onAreaKey(event, page) {
  if (props.marking || !props.region?.box || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  emit('area-step', { page, direction: event.key === 'ArrowUp' ? -1 : 1 })
}

// --- The names beside the page, level with what they name -------------------------

const heights = reactive({})
const observers = new Map()

function observe(el, page) {
  if (!el || observers.has(page) || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(([entry]) => {
    heights[page] = Math.round(entry.contentRect.height)
  })
  observer.observe(el)
  observers.set(page, observer)
}

onBeforeUnmount(() => observers.forEach(observer => observer.disconnect()))

// A name's height as drawn (it wraps in a narrow column), else a first guess.
const LABEL_HEIGHT = 18
const REGION_LABEL_HEIGHT = 34
const labelHeights = reactive({})
const labelEls = new Map()

function keepLabel(el, page, key) {
  if (el) labelEls.set(`${page}:${key}`, el)
  else labelEls.delete(`${page}:${key}`)
}

function measureLabels() {
  labelEls.forEach((el, id) => {
    const height = el.offsetHeight
    if (height && labelHeights[id] !== height) labelHeights[id] = height
  })
}

onMounted(() => nextTick(measureLabels))
onUpdated(measureLabels)

function gutterLabels(page) {
  const height = heights[page]
  if (!height) return []
  const sized = (key, guess) => labelHeights[`${page}:${key}`] ?? guess
  const items = partGroups(props.parts, page, props.region)
    .filter(group => !(props.correctable && group.partIds.every(id => coveredIds.value.has(id))))
    .map(group => ({ key: group.key, kind: group.kind, text: t(`studio.templates.part_kinds.${group.kind}`), y: group.box.y, mid: group.box.y + group.box.h / 2, height: sized(group.key, LABEL_HEIGHT) }))
  // On the correction layer the area carries its own name, on the page
  if (props.region?.page === page && props.region.box && !(props.correctable && shape.value === 'box')) {
    const top = shape.value === 'line' ? markerY.value : props.region.box.y
    const text = props.regionLabel || (shape.value === 'line' ? t('studio.templates.region_label_line') : t('studio.templates.region_label'))
    items.push({ key: 'region', kind: 'region', text, y: Math.max(0, top - 0.008), height: sized('region', REGION_LABEL_HEIGHT) })
  }
  return stackLabels(items, height).map(label => ({ ...label, leader: leaderOffset(label, height) }))
}

// --- Drawing a region (a mouse or a pen; a finger scrolls the page) ---------------

const draft = ref(null)
let start = null

function pointAt(event, layer) {
  const rect = layer.getBoundingClientRect()
  return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
}

function startDraw(event, page, anyPointer = false) {
  // Drawing for a region by choice (a finger too, the page not scrolling meanwhile); else mouse or pen only
  if (!props.selectable || event.button !== 0 || (event.pointerType === 'touch' && !anyPointer)) return
  event.preventDefault()
  event.currentTarget.setPointerCapture?.(event.pointerId)
  start = { page, layer: event.currentTarget, point: pointAt(event, event.currentTarget) }
  draft.value = null
}

/**
 * Marking the content's area takes where it starts: a click is enough, the
 * page taking it on to the footer. Across the page's text, however straight
 * a drag was. Any other drawing keeps both corners.
 */
function drawnBox(from, to, page) {
  if (!props.marking) return boxBetween(from, to)
  const top = Math.max(0, Math.min(from.y, to.y))
  const bottom = Math.min(1, Math.max(top + 0.03, Math.max(from.y, to.y)))
  const onPage = props.parts.filter(part => part.page === page && part.box)
  const left = onPage.length ? Math.min(...onPage.map(part => part.box.x)) : 0.08
  const right = onPage.length ? Math.max(...onPage.map(part => part.box.x + part.box.w)) : 0.92
  return clampArea({ x: left, y: top, w: Math.max(0.2, right - left), h: bottom - top })
}

function moveDraw(event) {
  if (!start) return
  const box = drawnBox(start.point, pointAt(event, start.layer), start.page)
  draft.value = box ? { page: start.page, box } : null
}

function endDraw(event) {
  if (!start) return
  const page = start.page
  const box = drawnBox(start.point, pointAt(event, start.layer), page)
  start = null
  draft.value = null
  if (box) emit('draw', { page, box })
}

function cancelDraw() {
  start = null
  draft.value = null
}

function partLabel(part) {
  return t(`studio.templates.part_kinds.${part.kind}`)
}

function percent(value) {
  return `${Math.max(0, Math.min(100, value * 100)).toFixed(3)}%`
}

/** Page fractions from the top-left corner, whatever the page's direction. */
function boxStyle(box) {
  return { left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }
}

/** An insertion's marker: across the block's width, in the white space above it. */
function gapStyle(box) {
  return { left: percent(box.x), top: percent(markerY.value ?? (box.y + box.h / 2)), width: percent(box.w) }
}

/** The block itself inside its larger clickable area, as percentages of that area. */
function innerStyle(hit) {
  const top = hit.box.h ? ((hit.part.box.y - hit.box.y) / hit.box.h) * 100 : 0
  const height = hit.box.h ? (hit.part.box.h / hit.box.h) * 100 : 100
  return { top: `${top.toFixed(3)}%`, height: `${height.toFixed(3)}%` }
}
</script>

<style scoped>
/* The pages, one under the other; zoomed on a phone, they scroll sideways in here, not the window */
.stage-scroller {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 1.5rem;
}

/* The zoom: shown on a phone only, at the stage's end, as the quick builder's */
.stage-zoom {
  display: none;
  align-self: flex-end;
  align-items: center;
  border-radius: var(--radius-lg);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  background: #fff;
}

.zoom-button,
.zoom-value {
  display: inline-flex;
  min-inline-size: 2.75rem;
  min-block-size: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  padding-inline: 0.375rem;
  font-size: var(--text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
  transition: transform 160ms var(--ease-out), background-color 150ms ease;
}

.zoom-value {
  min-inline-size: 3.5rem;
}

.zoom-button:disabled {
  color: var(--color-ink-300);
}

.zoom-button:not(:disabled):active,
.zoom-value:active {
  transform: scale(0.97);
}

.zoom-button:focus-visible,
.zoom-value:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

@media (max-width: 767px) {
  .stage-zoom {
    display: inline-flex;
  }

  /* Zoomed: held at the top of the view as the page scrolls under it (not at 100%, where it covers
     nothing), above the page's parts, under the top bar and the save bar; the DOM order is unchanged */
  .stage-zoom.is-sticky {
    position: sticky;
    top: 0.5rem;
    z-index: 10;
    box-shadow: inset 0 0 0 1px var(--color-ink-200), var(--shadow-md);
  }

  /* A part brought into view by focus lands below the held zoom (its gap, its 2.75rem, a gap), not under it */
  :global(html:has(.stage-zoom.is-sticky)) {
    scroll-padding-block-start: calc(0.5rem + 2.75rem + 0.5rem);
  }

  .stage-scroller.is-zoomed {
    align-items: flex-start;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    padding-block-end: 0.5rem;
  }

  .stage-scroller.is-zoomed .stage-page {
    flex: none;
    width: calc(var(--zoom) * 100%);
    max-width: none;
  }
}

/* Below 640px the dashboard's top bar (h-16, sticky) sits over the page: the zoom holds just under it */
@media (max-width: 639px) {
  .stage-zoom.is-sticky {
    top: calc(4rem + 0.5rem);
  }

  :global(html:has(.stage-zoom.is-sticky)) {
    scroll-padding-block-start: calc(4rem + 0.5rem + 2.75rem + 0.5rem);
  }
}

@media (prefers-reduced-motion: reduce) {
  .zoom-button,
  .zoom-value {
    transition: none;
  }
}

/*
 * A whole page in view on a laptop: as wide as the column allows, no taller
 * than the window. With its parts shown, the names take a column at the
 * page's start side, outside it.
 */
.stage-page {
  --gutter: 0rem;
  --fit-offset: 17rem;
  max-width: calc(34rem + var(--gutter));
  padding-inline-start: var(--gutter);
}

@media (min-width: 768px) {
  .stage-page.has-gutter {
    --gutter: 6.75rem;
  }
}

@media (min-width: 1024px) {
  .stage-page.has-gutter {
    --gutter: 8.75rem;
  }

  /* min() outside calc(): cssnano's postcss-calc cannot parse min() inside calc(), and the
     error it throws keeps the client build reachable (scripts/build-stage.mjs) */
  .stage-page {
    max-width: min(calc(34rem + var(--gutter)), calc((100dvh - var(--fit-offset)) / 1.414 + var(--gutter)));
  }

  /* Enlarged: as wide as the view allows, the page read at the projector's distance */
  .stage-page.is-large {
    max-width: calc(54rem + var(--gutter));
  }
}

.part-box {
  position: absolute;
  border-radius: var(--radius-sm);
}

/* The header and footer: the file's own, quietly outlined */
.part-box.is-kept {
  outline: 1.5px dashed color-mix(in oklab, var(--color-ink-400) 75%, transparent);
  outline-offset: 1px;
  background: color-mix(in oklab, var(--color-ink-500) 5%, transparent);
  transition: outline-color 150ms var(--ease-out), background-color 150ms var(--ease-out);
}

/*
 * Where the content starts, between blocks: a little room opened in the
 * page's flow, with a caret and a short bar at the start of the line. It
 * reads "it starts here", not an underline.
 */
.region-gap {
  position: absolute;
  height: 10px;
  transform: translateY(-50%);
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 9%, #fff);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--color-brand-500) 35%, transparent);
  transition:
    left 220ms var(--ease-out),
    top 220ms var(--ease-out),
    width 220ms var(--ease-out),
    box-shadow 150ms var(--ease-out);
}

/* A caret pointing along the line (a right-to-left page: leftward; mirrored for a left-to-right one) */
.gap-caret {
  position: absolute;
  inset-inline-start: 4px;
  top: 50%;
  width: 6px;
  height: 8px;
  transform: translateY(-50%);
  background: var(--color-brand-600);
  clip-path: polygon(100% 0, 0 50%, 100% 100%);
}

.gap-bar {
  position: absolute;
  inset-inline-start: 13px;
  top: 50%;
  width: 34%;
  height: 3px;
  transform: translateY(-50%);
  border-radius: var(--radius-full);
  background: var(--color-brand-500);
}

.region-gap.is-lit {
  box-shadow: 0 0 0 1.5px var(--color-brand-600), 0 0 0 5px color-mix(in oklab, var(--color-brand-500) 18%, transparent);
}

/* Where the content goes, in place of the marker or in a region drawn */
.region-box {
  position: absolute;
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 10%, transparent);
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
  transition:
    left 220ms var(--ease-out),
    top 220ms var(--ease-out),
    width 220ms var(--ease-out),
    height 220ms var(--ease-out);
}

.region-box.is-lit {
  box-shadow: inset 0 0 0 2px var(--color-brand-600), 0 0 0 4px color-mix(in oklab, var(--color-brand-500) 22%, transparent);
}

/* A block of the body: a faint dashed outline at rest, a firm one when pointed at or focused */
.part-box.is-target {
  cursor: pointer;
  background: transparent;
}

.part-box.is-target:disabled {
  cursor: default;
}

.block-outline {
  position: absolute;
  inset-inline: 0;
  border-radius: var(--radius-sm);
  outline: 1px dashed color-mix(in oklab, var(--color-ink-400) 55%, transparent);
  outline-offset: 1px;
  transition: outline-color 150ms var(--ease-out), background-color 150ms var(--ease-out);
}

.part-box.is-current .block-outline {
  outline-color: color-mix(in oklab, var(--color-brand-500) 55%, transparent);
}

.part-box.is-lit .block-outline,
.part-box.is-kept.is-lit {
  outline-color: var(--color-brand-500);
  background: color-mix(in oklab, var(--color-brand-500) 7%, transparent);
}

/* Where the content would go: a dashed line at the block's top, and a word in its middle */
.insert-preview {
  position: absolute;
  inset-inline: 0;
  height: 0;
  border-top: 2px dashed var(--color-brand-500);
  transform: translateY(-3px);
  opacity: 0;
  transition: opacity 150ms var(--ease-out);
}

.target-chip {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 12px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: var(--radius-full);
  padding: 1px 8px;
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 18px;
  color: var(--color-brand-700);
  background: #fff;
  box-shadow: 0 0 0 1.5px var(--color-brand-500), var(--shadow-sm);
  opacity: 0;
  pointer-events: none;
  transition: opacity 150ms var(--ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .part-box.is-target:not(.is-current):not(:disabled):hover .block-outline {
    outline: 1.5px dashed var(--color-brand-500);
    background: color-mix(in oklab, var(--color-brand-500) 6%, transparent);
  }

  .part-box.is-target:not(.is-current):not(:disabled):hover .target-chip,
  .part-box.is-target:not(.is-current):not(:disabled):hover .insert-preview {
    opacity: 1;
  }
}

.part-box.is-target:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  box-shadow: 0 0 0 2px #fff;
}

.part-box.is-target:not(.is-current):focus-visible .target-chip,
.part-box.is-target:not(.is-current):focus-visible .insert-preview {
  opacity: 1;
}

.part-box.is-target:not(.is-current):focus-visible .block-outline {
  outline: 1.5px dashed var(--color-brand-500);
  background: color-mix(in oklab, var(--color-brand-500) 6%, transparent);
}

/* The names, in a column at the page's start side (from a tablet's width; on a phone the legend above the page names them) */
.gutter {
  display: none;
}

@media (min-width: 768px) {
  .gutter {
    display: block;
  }
}

.gutter {
  position: absolute;
  top: 0;
  bottom: 0;
  inset-inline-start: calc(-1 * var(--gutter));
  width: calc(var(--gutter) - 0.5rem);
}

.gutter-label {
  position: absolute;
  inset-inline: 0;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  font-size: var(--text-xs);
  line-height: 1rem;
  font-weight: 500;
  color: var(--color-ink-600);
  transition: color 150ms var(--ease-out);
}

/* A short rule from the name toward the page */
.gutter-label::after {
  content: "";
  flex: 1;
  min-width: 6px;
  /* Level with what it names: the middle of a thin strip (a Word header of a line), else 8px down */
  margin-top: var(--leader, 0.5rem);
  border-top: 1px solid var(--color-ink-200);
}

.gutter-label.is-lit {
  color: var(--color-brand-700);
}

.gutter-label.is-lit::after {
  border-top-color: var(--color-brand-400);
}

.gutter-label.is-region {
  font-weight: 600;
  color: var(--color-brand-800);
}

.gutter-label.is-region::after {
  border-top: 2px solid var(--color-brand-500);
}

/* Where a region is drawn: the whole page, a crosshair */
.draw-layer {
  position: absolute;
  inset: 0;
  cursor: crosshair;
  user-select: none;
}

.draft-box {
  position: absolute;
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 8%, transparent);
  outline: 2px dashed var(--color-brand-500);
  pointer-events: none;
}

.draw-hint {
  position: absolute;
  left: 50%;
  top: 46%;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  border-radius: var(--radius-full);
  padding: 4px 10px;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-brand-800);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-brand-200), var(--shadow-sm);
  pointer-events: none;
}

/* --- The correction layer (R4) ------------------------------------------------- */

/*
 * Every block, quietly there: a hairline, solid (dashes read as a guess
 * elsewhere in the studio); the file's own header, footer, declaration and
 * signatures a light tint. Firm when pointed at, focused or open.
 */
.part-box.is-part {
  cursor: pointer;
  background: transparent;
  outline: 1px solid color-mix(in oklab, var(--color-ink-300) 45%, transparent);
  outline-offset: 1px;
  transition: outline-color 150ms var(--ease-out), background-color 150ms var(--ease-out);
}

.part-box.is-part.is-kept {
  outline-color: color-mix(in oklab, var(--color-ink-400) 55%, transparent);
  background: color-mix(in oklab, var(--color-ink-500) 6%, transparent);
}

.part-box.is-part:disabled,
.part-box.is-part.is-fixed {
  cursor: default;
}

.part-box.is-part.is-lit,
.part-box.is-part:focus-visible {
  outline: 1.5px solid var(--color-brand-500);
  background: color-mix(in oklab, var(--color-brand-500) 7%, transparent);
}

@media (hover: hover) and (pointer: fine) {
  .part-box.is-part:not(:disabled):not(.is-fixed):hover {
    outline: 1.5px solid var(--color-brand-500);
    background: color-mix(in oklab, var(--color-brand-500) 6%, transparent);
  }
}

/* Left out of every form: struck through, quietly, and said */
.part-box.is-part.is-ignored {
  outline-color: color-mix(in oklab, var(--color-ink-400) 70%, transparent);
  background: repeating-linear-gradient(-45deg, color-mix(in oklab, var(--color-ink-500) 12%, transparent) 0 2px, transparent 2px 7px);
}

.ignored-chip {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 6px;
  transform: translateY(-50%);
  border-radius: var(--radius-full);
  padding: 0 6px;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 16px;
  color: var(--color-ink-700);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200);
}

/* A block of the logo and details: its group's one outline says it; the block itself is only where to click */
.part-box.is-part.is-letterhead:not(:focus-visible),
.part-box.is-part.is-letterhead:not(:focus-visible):hover {
  outline-color: transparent;
  background: transparent;
}

.letterhead-outline {
  pointer-events: none;
}

/*
 * Its dashed line, like a kept band's: just outside its box. Where the header
 * ends right over it, the line starts at its box's top and the header's own
 * line is drawn inside the header (ending 2px above it); where the next block
 * starts right under it, the line ends 4px above that block (whose own line
 * reaches 2px out), so 2px of air is always between them.
 */
.part-box.is-part.is-kept.is-over-letterhead {
  outline-offset: -3px;
}

.letterhead-outline::before {
  content: "";
  position: absolute;
  inset: -2.5px;
  border: 1.5px dashed color-mix(in oklab, var(--color-ink-400) 75%, transparent);
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-ink-500) 5%, transparent);
  transition: border-color 150ms var(--ease-out), background-color 150ms var(--ease-out);
}

.letterhead-outline.is-under-header::before {
  top: 0;
}

.letterhead-outline.is-above-part::before {
  bottom: 4px;
}

.letterhead-outline.is-lit::before {
  border-color: var(--color-brand-500);
  background: color-mix(in oklab, var(--color-brand-500) 7%, transparent);
}

/* A part that follows the form inside the frame (its declaration, signatures and what comes after them): kept, solid, over the frame */
.part-box.is-part.is-kept-in-area {
  z-index: 3;
  outline: 1.5px solid color-mix(in oklab, var(--color-ink-500) 70%, transparent);
  outline-offset: 1px;
  background: color-mix(in oklab, #fff 84%, transparent);
}

.kept-chip {
  position: absolute;
  inset-block-start: 4px;
  inset-inline-end: 6px;
  border-radius: var(--radius-full);
  padding: 0 6px;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 16px;
  color: var(--color-ink-700);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-300);
}

/* Written over by the area: dimmed under it */
.part-box.is-part.is-covered {
  outline-color: transparent;
  background: color-mix(in oklab, #fff 55%, transparent);
}

/* The roles, in a small panel at the block */
.role-panel {
  display: flex;
  width: 17.5rem;
  flex-direction: column;
  gap: 0.5rem;
  padding: 0.625rem;
}

.role-title {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.role-options {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.25rem;
}

.role-option {
  display: inline-flex;
  min-height: 2.25rem;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--radius-md);
  padding: 0.25rem 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  text-align: start;
  color: var(--color-ink-800);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  transition: background-color 150ms var(--ease-out), box-shadow 150ms var(--ease-out), transform 160ms var(--ease-out);
}

.role-option:hover {
  background: var(--color-ink-50);
}

.role-option:active {
  transform: scale(0.97);
}

.role-option[aria-checked='true'] {
  color: var(--color-brand-800);
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
}

.role-option:focus-visible,
.role-place:focus-visible,
.role-back:focus-visible,
.area-label:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.role-place {
  display: inline-flex;
  min-height: 2.25rem;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  border-radius: var(--radius-md);
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-brand-700);
  background: var(--color-brand-50);
  transition: background-color 150ms var(--ease-out), transform 160ms var(--ease-out);
}

.role-place:hover {
  background: var(--color-brand-100);
}

/* A finger's size on a touch screen */
@media (pointer: coarse) {
  .role-option,
  .role-place {
    min-height: 2.75rem;
  }
}

.role-place:active {
  transform: scale(0.97);
}

.role-back {
  align-self: flex-start;
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--color-ink-600);
  text-decoration: underline;
  text-underline-offset: 3px;
}

/* Where the form goes: the area, its name the handle that moves it, its edges that resize it */
.area-box {
  position: absolute;
  z-index: 2;
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 10%, transparent);
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
  pointer-events: none;
  transition:
    top 220ms var(--ease-out),
    height 220ms var(--ease-out);
}

.area-box.is-dragging,
.area-controls.is-dragging {
  transition: none;
}

/* The frame's name and top edge, over everything on the page that the frame may hold (z 3) */
.area-controls {
  position: absolute;
  z-index: 5;
  pointer-events: none;
  transition:
    top 220ms var(--ease-out),
    height 220ms var(--ease-out);
}

.area-box.is-lit {
  box-shadow: inset 0 0 0 2px var(--color-brand-600), 0 0 0 4px color-mix(in oklab, var(--color-brand-500) 22%, transparent);
}

.area-label {
  position: absolute;
  inset-block-start: 6px;
  left: 50%;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 12px);
  white-space: nowrap;
  border-radius: var(--radius-full);
  padding: 2px 10px;
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 20px;
  color: #fff;
  background: var(--color-brand-600);
  box-shadow: var(--shadow-sm);
  cursor: ns-resize;
  touch-action: none;
  pointer-events: auto;
}

.area-handle {
  position: absolute;
  inset-inline: 18%;
  height: 12px;
  cursor: ns-resize;
  touch-action: none;
  pointer-events: auto;
}

.area-handle::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 36px;
  height: 4px;
  transform: translate(-50%, -50%);
  border-radius: var(--radius-full);
  background: var(--color-brand-600);
  box-shadow: 0 0 0 2px #fff;
}

/* Just inside the frame's top: never drawn over what is kept above it (the header, the logo and details) */
.area-handle.is-top {
  top: 0;
}

/* A finger draws here rather than scrolling the page */
.draw-layer.is-marking {
  z-index: 3;
  touch-action: none;
  background: color-mix(in oklab, var(--color-brand-500) 4%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .region-box,
  .region-gap,
  .part-box.is-kept,
  .letterhead-outline::before,
  .block-outline,
  .insert-preview,
  .target-chip,
  .gutter-label,
  .part-box.is-part,
  .role-option,
  .role-place,
  .area-box,
  .area-controls {
    transition: none;
  }
}
</style>
