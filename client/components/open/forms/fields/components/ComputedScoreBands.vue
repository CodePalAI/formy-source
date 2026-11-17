<template>
  <div>
    <!--
      Empty state. One click still writes a whole working ladder, because the
      alternative — discovering text blocks, mentions and range conditions
      independently — is what made this unreachable in the first place. The
      difference is that the ladder is now a starting point rather than the
      only shape available.
    -->
    <template v-if="!bands.length">
      <UButton
        color="neutral"
        variant="outline"
        block
        class="mt-3"
        icon="i-heroicons-plus-20-solid"
        :label="$t('editor.field_options.computed.add_score_bands')"
        @click="createInitialBands"
      />
      <small class="mt-1 block text-xs text-ink-500">
        {{ $t('editor.field_options.computed.add_score_bands_help') }}
      </small>
    </template>

    <template v-else>
      <div class="mt-3 flex items-baseline justify-between gap-2">
        <span class="text-sm font-medium text-ink-900">
          {{ $t('editor.field_options.computed.bands_title') }}
        </span>
        <span
          class="shrink-0 text-xs text-ink-500 tabular-nums"
          dir="ltr"
        >{{ range.min }}–{{ range.max }}</span>
      </div>

      <!--
        Only the top of each band is editable, and the bottom of the next one
        follows it. An author cannot express an overlap or a gap here, which is
        the entire reason the ladder is edited as cut points rather than as two
        independent numbers per row.
      -->
      <div class="edge-clip relative mt-1.5 overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700">
        <div
          v-for="(band, index) in bands"
          :key="band.id"
          class="flex items-center gap-2 border-b border-neutral-200 bg-white px-2 py-1.5 last:border-b-0 dark:border-neutral-700 dark:bg-neutral-800"
        >
          <template v-if="confirmingRemoval === band.id">
            <span class="min-w-0 flex-1 text-xs text-ink-700">
              {{ $t('editor.field_options.computed.band_remove_confirm') }}
            </span>
            <UButton
              color="error"
              variant="soft"
              size="xs"
              :label="$t('editor.field_options.computed.band_remove_yes')"
              @click="removeBand(index)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              :label="$t('editor.field_options.computed.band_remove_no')"
              @click="confirmingRemoval = null"
            />
          </template>

          <template v-else>
            <span class="w-4 shrink-0 text-center text-xs text-ink-500 tabular-nums">
              {{ index + 1 }}
            </span>

            <!--
              The bottom is never typed: it is the previous band's top plus one.
              Showing it read-only is what makes the ladder legible as a ladder.
            -->
            <span
              class="w-10 shrink-0 text-center text-xs text-ink-500 tabular-nums"
              dir="ltr"
            >{{ band.from }}</span>

            <span class="shrink-0 text-xs text-ink-500">
              {{ $t('editor.field_options.computed.band_to') }}
            </span>

            <span
              v-if="index === bands.length - 1"
              class="w-14 shrink-0 text-center text-xs text-ink-500 tabular-nums"
              dir="ltr"
            >{{ band.to }}</span>
            <input
              v-else
              type="number"
              step="1"
              dir="ltr"
              inputmode="numeric"
              class="w-14 shrink-0 rounded border border-neutral-200 bg-transparent px-1.5 py-0.5 text-center text-xs tabular-nums text-neutral-900 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary dark:border-neutral-600 dark:text-neutral-100"
              :value="band.to"
              :min="band.from"
              :max="maxTopFor(index)"
              :aria-label="$t('editor.field_options.computed.band_top_for', { index: index + 1 })"
              @change="setBandTop(index, $event.target.value)"
            >

            <!--
              The paragraph itself is a separate block further down the form, so
              the row that defines its range is the natural place to reach it
              from. Without this the author has to hunt for "תוצאה 3" by eye.
            -->
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              class="ms-auto"
              icon="i-heroicons-pencil-square-20-solid"
              :aria-label="$t('editor.field_options.computed.band_edit_text')"
              :title="$t('editor.field_options.computed.band_edit_text')"
              @click="editBandText(index)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-trash-20-solid"
              :disabled="bands.length < 2"
              :aria-label="$t('editor.field_options.computed.band_remove')"
              :title="$t('editor.field_options.computed.band_remove')"
              @click="confirmingRemoval = band.id"
            />
          </template>
        </div>
      </div>

      <div class="mt-1.5 flex items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-plus-20-solid"
          :disabled="!canAddBand"
          :label="$t('editor.field_options.computed.band_add')"
          @click="addBand"
        />
        <small class="text-xs text-ink-500">
          {{ canAddBand
            ? $t('editor.field_options.computed.bands_help')
            : $t('editor.field_options.computed.bands_full') }}
        </small>
      </div>

      <p
        v-if="unreachableBands"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.field_options.computed.bands_unreachable') }}</span>
      </p>
    </template>
  </div>
</template>

<script setup>
/**
 * The result paragraphs a scored questionnaire ends with, edited as one ladder.
 *
 * Authored one band at a time this is four separate concepts per paragraph — a
 * block, a mention of the total, two comparisons and the arithmetic that keeps
 * them from overlapping the neighbours — repeated without a typo in any bound.
 * Here the only number the author types is where one band ends; everything else
 * follows from it. The ladder arithmetic itself lives in `scoreBands.js`, so
 * this component is only the part that draws it and writes blocks back.
 */
import {
  bandConditions,
  hasUnreachableBand,
  initialBandBounds,
  readScoreBands,
  splitTarget,
  withBandTop,
  withoutBand,
} from '~/lib/forms/computed/scoreBands.js'
import { generateUUID } from '~/lib/utils.js'
import { useWorkingFormStore } from '~/stores/working_form'

const props = defineProps({
  field: { type: Object, required: true },
  range: { type: Object, required: true },
})

const { t } = useI18n()
const workingFormStore = useWorkingFormStore()

const confirmingRemoval = ref(null)

const properties = computed(() => workingFormStore.content?.properties || [])

const range = computed(() => props.range)

const bands = computed(() => readScoreBands(properties.value, props.field.id, range.value))

const unreachableBands = computed(() => hasUnreachableBand(bands.value, range.value))

/** The highest top row `index` may take while leaving its neighbour a point. */
const maxTopFor = (index) => (bands.value[index + 1]?.to ?? range.value.max) - 1

const canAddBand = computed(() => bands.value.length > 0 && splitTarget(bands.value) !== null)

/**
 * A band's editor label carries its range, which goes stale the moment the
 * range moves. Regenerating it silently would throw away a name the author
 * chose, so only labels still matching the generated shape are rewritten —
 * matched against the pattern the translation itself produces, so it holds in
 * every locale.
 */
const autoNamePattern = computed(() => {
  // A private-use code point, so the sentinel cannot collide with anything a
  // translation might legitimately contain.
  const sentinel = '\uE000'
  const sample = t('editor.field_options.computed.score_band_name', {
    index: sentinel, from: sentinel, to: sentinel,
  })
  const escaped = sample.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replaceAll(sentinel, '-?\\d+')}$`)
})

const bandName = (index, from, to) => t(
  'editor.field_options.computed.score_band_name',
  { index: index + 1, from, to },
)

const escapeText = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const escapeAttribute = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Give one block the logic and label its position in the ladder implies. */
const applyPosition = (block, { from, to, index, total }) => {
  block.logic = {
    operatorIdentifier: 'and',
    conditions: {
      operatorIdentifier: 'and',
      children: bandConditions(props.field.id, {
        from,
        to,
        isFirst: index === 0,
        isLast: index === total - 1,
      }),
    },
    actions: ['show-block'],
  }

  if (autoNamePattern.value.test(block.name || '')) {
    block.name = bandName(index, from, to)
  }

  return block
}

/**
 * Write a ladder back, in one pass over the properties. Blocks the ladder no
 * longer contains are dropped, so a removal and the bound its neighbour
 * inherits land in the same undo step.
 */
const commit = (ladder) => {
  const keep = new Map(ladder.map((band, index) => [band.id, { band, index }]))
  const dropped = new Set(bands.value.map((band) => band.id).filter((id) => !keep.has(id)))

  const next = properties.value
    .filter((property) => !dropped.has(property?.id))
    .map((property) => {
      const entry = keep.get(property?.id)
      if (!entry) return property

      return applyPosition({ ...property }, {
        from: entry.band.from,
        to: entry.band.to,
        index: entry.index,
        total: ladder.length,
      })
    })

  workingFormStore.setProperties(next)
}

const setBandTop = (index, raw) => {
  const parsed = Number(String(raw).trim())
  if (!Number.isFinite(parsed)) return

  commit(withBandTop(bands.value, index, parsed, range.value))
}

/** The mention that puts the total itself inside the paragraph. */
const mention = () => `<span mention="true" mention-field-id="${props.field.id}"`
  + ` mention-field-name="${escapeAttribute(props.field.name || '')}"`
  + ' mention-fallback="" contenteditable="false" class="mention-item">'
  + `${escapeText(props.field.name || '')}</span>`

const newBandBlock = (index, from, to) => ({
  id: `${props.field.id}-band-${generateUUID().slice(0, 8)}`,
  type: 'nf-text',
  name: bandName(index, from, to),
  hidden: true,
  help_position: 'below_input',
  content: `<p>${escapeText(t('editor.field_options.computed.score_band_text', { from, to }))} ${mention()}</p>`,
  logic: { operatorIdentifier: 'and', conditions: { operatorIdentifier: 'and', children: [] }, actions: ['show-block'] },
})

/**
 * Insert blocks directly after `afterId`, so the author reads the ladder top to
 * bottom in the order a respondent hits it.
 */
const insertBlocks = (blocks, afterId) => {
  const next = [...properties.value]
  const at = next.findIndex((property) => property?.id === afterId)
  next.splice(at === -1 ? next.length : at + 1, 0, ...blocks)
  workingFormStore.setProperties(next)
}

const createInitialBands = () => {
  const bounds = initialBandBounds(range.value)
  if (!bounds.length) return

  insertBlocks(
    bounds.map(({ from, to }, index) => applyPosition(
      newBandBlock(index, from, to),
      { from, to, index, total: bounds.length },
    )),
    props.field.id,
  )
}

const addBand = () => {
  const target = splitTarget(bands.value)
  if (!target) return

  const { index, cut } = target
  const above = bands.value[index]

  // Positioned before it is inserted: a block with no conditions is not part of
  // any ladder, so an unpositioned one would not be read back at all.
  const block = applyPosition(
    newBandBlock(index + 1, cut + 1, above.to),
    { from: cut + 1, to: above.to, index: index + 1, total: bands.value.length + 1 },
  )

  insertBlocks([block], above.id)

  // Committed against the ladder the insert produced, so the neighbour's new
  // top and every label below it move in the same step.
  nextTick(() => commit(withBandTop(bands.value, index, cut, range.value)))
}

const removeBand = (index) => {
  confirmingRemoval.value = null
  commit(withoutBand(bands.value, index))
}

const editBandText = (index) => {
  const block = properties.value.find((property) => property?.id === bands.value[index]?.id)
  if (block) workingFormStore.openSettingsForField(block, true)
}
</script>
