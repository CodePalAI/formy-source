/**
 * The ladder of result paragraphs a scored questionnaire ends with.
 *
 * Each paragraph is an ordinary hidden text block revealed by a range condition
 * on the computed total. Nothing here is stored beside them: a ladder is read
 * back out of the blocks it already is, so a set of bands built before this
 * module existed — or assembled by hand in the logic editor — is understood the
 * same way as one this module wrote.
 *
 * Every operation takes a ladder and returns a ladder. Bands are adjacent by
 * construction (each band starts one point after the previous one ends), which
 * is what makes an overlap or a gap unreachable rather than merely validated
 * against.
 */

/** Comparators a band's bounds can be written with, and the offset each implies. */
const LOWER_OPERATORS = { greater_than: 1, greater_than_or_equal_to: 0 }
const UPPER_OPERATORS = { less_than_or_equal_to: 0, less_than: -1 }

/**
 * Whether a block's visibility is decided solely by a numeric comparison
 * against `fieldId`. Recognising bands by what they do rather than by a marker
 * is what lets an existing ladder be adopted without a migration.
 */
export function isBandBlock(block, fieldId) {
  if (block?.type !== 'nf-text') return false
  if (!block?.logic?.actions?.includes('show-block')) return false

  const children = block?.logic?.conditions?.children
  if (!Array.isArray(children) || children.length === 0) return false

  return children.every((child) => (
    child?.identifier === fieldId
    && (child?.value?.operator in LOWER_OPERATORS || child?.value?.operator in UPPER_OPERATORS)
    && Number.isFinite(Number(child?.value?.value))
  ))
}

/** The bounds a block's conditions express; `null` where the band is open. */
export function bandBoundsOf(block) {
  let from = null
  let to = null

  for (const child of block?.logic?.conditions?.children || []) {
    const operator = child?.value?.operator
    const value = Number(child?.value?.value)
    if (operator in LOWER_OPERATORS) from = value + LOWER_OPERATORS[operator]
    if (operator in UPPER_OPERATORS) to = value + UPPER_OPERATORS[operator]
  }

  return { from, to }
}

/**
 * The ladder `fieldId` drives, bottom band first.
 *
 * The outermost bounds are left open in the stored logic — a total can only
 * fall outside the reachable range if a question is re-scored later, and an
 * open ladder still catches it — so they are filled in from `range` purely so
 * the panel has two numbers to show.
 */
export function readScoreBands(properties, fieldId, range) {
  return (Array.isArray(properties) ? properties : [])
    .filter((block) => isBandBlock(block, fieldId))
    .map((block) => ({ id: block.id, ...bandBoundsOf(block) }))
    .sort((a, b) => (a.from ?? -Infinity) - (b.from ?? -Infinity))
    .map((band) => ({
      ...band,
      from: band.from ?? range.min,
      to: band.to ?? range.max,
    }))
}

/**
 * The conditions one band's position in the ladder implies. The ends stay
 * unbounded so no total can fall past the ladder entirely.
 */
export function bandConditions(fieldId, { from, to, isFirst, isLast }) {
  const condition = (operator, value) => ({
    identifier: fieldId,
    value: { operator, property_meta: { id: fieldId, type: 'computed' }, value },
  })

  const conditions = []
  if (!isFirst) conditions.push(condition('greater_than', from - 1))
  if (!isLast) conditions.push(condition('less_than_or_equal_to', to))

  return conditions
}

/**
 * The starting ladder for a range: three bands, which is the smallest shape
 * with a middle and the one an author almost always wants before they begin
 * moving the cuts. Narrow ranges get however many whole-point bands they fit.
 */
export function initialBandBounds(range, count = 3) {
  const span = range.max - range.min
  if (!Number.isFinite(span) || span < 1) return []

  const bands = Math.min(count, Math.floor(span) + 1)
  // Floored rather than rounded: a cut that rounds up to the ceiling opens a
  // top band no total can reach, which is a worse answer than one band fewer.
  const cuts = [...new Set(Array.from({ length: bands - 1 }, (_, index) => (
    Math.floor(range.min + (span * (index + 1)) / bands)
  )).filter((cut) => cut >= range.min && cut < range.max))]

  return [...cuts, range.max].map((to, index) => ({
    from: index === 0 ? range.min : cuts[index - 1] + 1,
    to,
  }))
}

/**
 * Which band a new one should be carved out of, and where to cut it. The widest
 * band is chosen because it is the only choice that always leaves both halves
 * at least a point wide; `null` once every point has its own band.
 */
export function splitTarget(bands) {
  let index = -1
  let widest = 0

  bands.forEach((band, at) => {
    const width = band.to - band.from
    if (width >= 1 && width >= widest) {
      widest = width
      index = at
    }
  })

  if (index === -1) return null
  return { index, cut: Math.floor((bands[index].from + bands[index].to) / 2) }
}

/**
 * Move the top of one band. The band above follows it down, which is the whole
 * reason a ladder is edited as cut points: there is no second number to keep in
 * sync, and no arrangement reachable from here can overlap or leave a gap.
 *
 * The value is clamped rather than rejected — a number typed past either end is
 * a legible intent, and a box that silently reverts reads as broken.
 */
export function withBandTop(bands, index, value, range) {
  if (index < 0 || index >= bands.length - 1) return bands

  const ceiling = (bands[index + 1]?.to ?? range.max) - 1
  const top = Math.min(Math.max(Math.round(value), bands[index].from), ceiling)

  return bands.map((band, at) => {
    if (at === index) return { ...band, to: top }
    if (at === index + 1) return { ...band, from: top + 1 }
    return band
  })
}

/**
 * Drop a band, handing its range to the neighbour that survives — the only way
 * the ladder stays gapless without asking the author to patch a bound they
 * never touched. The last band standing is kept: a ladder of none is just a
 * deleted feature.
 */
export function withoutBand(bands, index) {
  if (bands.length < 2 || index < 0 || index >= bands.length) return bands

  const removed = bands[index]
  const next = bands.filter((_band, at) => at !== index).map((band) => ({ ...band }))

  if (index === 0) next[0].from = removed.from
  else next[index - 1].to = removed.to

  return next
}

/** Whether any band sits where no total can land. */
export function hasUnreachableBand(bands, range) {
  return bands.some((band, index) => (
    band.from > band.to
    || (index > 0 && band.from > range.max)
    || (index < bands.length - 1 && band.to < range.min)
  ))
}
