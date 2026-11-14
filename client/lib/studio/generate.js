/**
 * What a follow-up changed in a generated form, read from the form itself:
 * its sections before and after, so the change can be named on screen
 * whatever the reply says. Sections and fields carry stable ids (`s1`, `f1`)
 * from the API that edits the form in place: they are matched by id, so a
 * renamed section or field reads as changed, not as one removed and another
 * added. A form from before the ids is matched by title and label (the numbers
 * move when a section is added). Pure, and tested.
 */

function sectionTitle(section) {
  return String(section?.title ?? '').trim()
}

function sectionFields(section) {
  return (Array.isArray(section?.rows) ? section.rows : [])
    .flatMap(row => (Array.isArray(row) ? row : []))
    .filter(field => field && typeof field === 'object')
}

function fieldLabel(field) {
  return String(field?.label ?? '').trim()
}

function hasId(item) {
  return item?.id !== undefined && item?.id !== null && String(item.id) !== ''
}

/** Every one of the items carries an id (and there is at least one). */
function allHaveIds(items) {
  return items.length > 0 && items.every(hasId)
}

/** Every one of the items carries an id of its own: a repeated one cannot say which is which. */
function allHaveOwnIds(items) {
  return allHaveIds(items) && new Set(items.map(item => String(item.id))).size === items.length
}

/** A section's fields as a comparable signature: id, label and type, in order. */
/** Who signs a section's own approval, when it has one ("signer" on a section). */
function signerOf(section) {
  const signer = section?.signer
  if (!signer) return ''
  return typeof signer === 'string' ? signer.trim() : String(signer.role ?? signer.label ?? signer.title ?? '').trim()
}

function signature(section) {
  return JSON.stringify(sectionFields(section).map(field => [hasId(field) ? String(field.id) : '', fieldLabel(field), String(field.type ?? '')]))
}

/** The fields a section gained, lost and renamed: by id when both sides carry them, else by label. */
function fieldChanges(earlier, section) {
  const was = sectionFields(earlier)
  const now = sectionFields(section)
  if (allHaveIds(was) && allHaveIds(now)) {
    const before = new Map(was.map(field => [String(field.id), field]))
    const ids = new Set(now.map(field => String(field.id)))
    return {
      addedFields: now.filter(field => !before.has(String(field.id))).map(fieldLabel).filter(Boolean),
      removedFields: was.filter(field => !ids.has(String(field.id))).map(fieldLabel).filter(Boolean),
      renamedFields: now
        .filter(field => before.has(String(field.id)) && fieldLabel(before.get(String(field.id))) !== fieldLabel(field))
        .map(field => ({ from: fieldLabel(before.get(String(field.id))), to: fieldLabel(field) })),
    }
  }
  const wasLabels = was.map(fieldLabel).filter(Boolean)
  const nowLabels = now.map(fieldLabel).filter(Boolean)
  return {
    addedFields: nowLabels.filter(label => !wasLabels.includes(label)),
    removedFields: wasLabels.filter(label => !nowLabels.includes(label)),
    renamedFields: [],
  }
}

/**
 * The sections of `next` a follow-up added or changed, each with its place in
 * `next` (0-based): by id when every section on both sides has one of its own,
 * else by title. Also what `specChanges` needs to name what was removed.
 */
function compareSections(previous, next) {
  const earlierSections = Array.isArray(previous.sections) ? previous.sections : []
  const after = Array.isArray(next.sections) ? next.sections : []
  const byId = allHaveOwnIds(earlierSections) && allHaveOwnIds(after)
  const keyOf = section => (byId ? String(section.id) : sectionTitle(section))
  const before = new Map(earlierSections.map(section => [keyOf(section), section]))

  const added = []
  const updated = []
  after.forEach((section, index) => {
    const key = keyOf(section)
    if (!key) return
    const earlier = before.get(key)
    if (!earlier) {
      added.push({ section, index })
      return
    }
    const retitled = sectionTitle(earlier) !== sectionTitle(section)
    const resigned = signerOf(earlier) !== signerOf(section)
    if (retitled || resigned || signature(earlier) !== signature(section)) updated.push({ section, index, earlier, retitled, resigned })
  })
  return { after, before, keyOf, added, updated }
}

/**
 * `{ added, updated, removed, signatures, renamed }` between two specs: each
 * section `{ n, title, fields }` (its number in the new form; an updated one
 * also with the fields it gained, lost and renamed, and its former title when
 * it was renamed), the signatures changed, and the form's new title when it
 * changed. Null when there is no earlier form to compare with.
 */
export function specChanges(previous, next) {
  if (!previous || !next) return null
  const { after, before, keyOf, added, updated } = compareSections(previous, next)
  const describe = section => ({ n: section?.n ?? null, title: sectionTitle(section), fields: sectionFields(section).length })

  const afterKeys = new Set(after.map(keyOf))
  const removed = [...before.entries()]
    .filter(([key]) => key && !afterKeys.has(key))
    .map(([, section]) => ({ title: sectionTitle(section) }))
    .filter(section => section.title)

  const roles = spec => JSON.stringify((Array.isArray(spec.signatures) ? spec.signatures : []).map(signer => String(signer?.role ?? '')))
  const nextTitle = String(next.title ?? '').trim()

  return {
    added: added.map(({ section }) => describe(section)),
    updated: updated.map(({ section, earlier, retitled, resigned }) => ({
      ...describe(section),
      ...fieldChanges(earlier, section),
      renamedFrom: retitled ? sectionTitle(earlier) : null,
      // The section's approval: who signs it now ('' once it has none), only when that changed.
      ...(resigned ? { signer: signerOf(section) } : {}),
    })),
    removed,
    signatures: roles(previous) !== roles(next),
    renamed: nextTitle && nextTitle !== String(previous.title ?? '').trim() ? nextTitle : null,
  }
}

/** A box as fractions of its page, kept on the page; null when it is not one. */
function pageBox(box, pageNumbers) {
  const page = Number(box?.page)
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(key => (box?.[key] === null || box?.[key] === '' ? Number.NaN : Number(box?.[key])))
  if (!Number.isInteger(page) || page < 1 || (pageNumbers.size && !pageNumbers.has(page))) return null
  if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || x >= 1 || y >= 1) return null
  const width = Math.min(w, 1 - x)
  const height = Math.min(h, 1 - y)
  return width > 0.002 && height > 0.002 ? { page, x, y, w: width, h: height } : null
}

/**
 * Where on its pages a follow-up's work is, to frame it there: the boxes of
 * the sections it added or changed, as the engine drew them. `sections` comes
 * with the pages, from the same answer (`[{ id, n, title, boxes: [{ page, x,
 * y, w, h }] }]`, a slot per section of the spec, in its order; a section the
 * engine could not draw keeps its slot, empty). A section is matched by its
 * id when the spec gives that id to it alone (the API keeps a repeated id in
 * its first slot only), else by its place when the two lists are as long and
 * the slot there carries no other id; `n` is only the number its bar prints,
 * and plays no part. `[{ key, page, box }]`, by page and down it; none for a
 * first form, an answer without them, or a section not placed.
 */
export function changedSectionMarks(previous, next, sections, pages = []) {
  if (!previous || !next || !Array.isArray(sections) || !sections.length) return []
  const { after, added, updated } = compareSections(previous, next)
  const pageNumbers = new Set((Array.isArray(pages) ? pages : []).map(page => Number(page?.page)).filter(Number.isInteger))
  const idsInSpec = new Map()
  after.filter(hasId).forEach(section => idsInSpec.set(String(section.id), (idsInSpec.get(String(section.id)) ?? 0) + 1))
  const slotById = new Map()
  sections.forEach((drawn) => {
    if (hasId(drawn) && !slotById.has(String(drawn.id))) slotById.set(String(drawn.id), drawn)
  })
  const samePlaces = sections.length === after.length

  const marks = []
  for (const { section, index } of [...added, ...updated]) {
    const ownId = hasId(section) && idsInSpec.get(String(section.id)) === 1 ? String(section.id) : null
    const atPlace = samePlaces ? sections[index] : null
    const drawn = (ownId && slotById.get(ownId))
      || (atPlace && (!hasId(atPlace) || !hasId(section) || String(atPlace.id) === String(section.id)) ? atPlace : null)
    const seen = new Set()
    for (const box of Array.isArray(drawn?.boxes) ? drawn.boxes : []) {
      const placed = pageBox(box, pageNumbers)
      if (!placed || seen.has(placed.page)) continue
      seen.add(placed.page)
      const { page, ...rest } = placed
      marks.push({ key: `${ownId ?? `#${index + 1}`}-${page}`, page, box: rest })
    }
  }
  return marks.sort((a, b) => a.page - b.page || a.box.y - b.box.y)
}

/** Whether a set of changes names anything at all. */
export function hasChanges(changes) {
  return Boolean(changes && (changes.added.length || changes.updated.length || changes.removed.length || changes.signatures || changes.renamed))
}

/**
 * How many of a list's items show whole in a box that does not scroll them:
 * those whose bottom is within the box (`limit`), counted from the first, and
 * never fewer than one, so there is always something to offer.
 */
export function wholeItems(bottoms, limit) {
  let count = 0
  for (const bottom of bottoms ?? []) {
    if (!(bottom <= limit + 0.5)) break
    count += 1
  }
  return Math.max(1, count)
}

/**
 * Names in a «מה השתנה» line, each in quotes like every other name there: the
 * first `shown`, then `more(count)` for the rest, e.g. «"בנק", "סניף" ועוד שדה
 * אחד». Each name is isolated, so a Latin or numbered one keeps its place in a
 * Hebrew line (and a Hebrew one in an English line).
 */
export function quotedNames(names, more, shown = 2) {
  const clean = (Array.isArray(names) ? names : []).map(name => String(name ?? '').trim()).filter(Boolean)
  const listed = clean.slice(0, shown).map(name => `"\u2068${name}\u2069"`).join(', ')
  const rest = clean.length - shown
  return rest > 0 ? `${listed} ${more(rest)}` : listed
}

/**
 * A turn the server refused without applying anything (409): `stale` when the
 * form moved on since the message was written (a message stopped earlier still
 * finished), `in_progress` while a turn on the form is still running. `state`
 * is the form as it now stands, in the same shape as any answer.
 */
export function generateConflict(cause) {
  const status = Number(cause?.status ?? cause?.statusCode ?? cause?.response?.status ?? 0)
  const state = cause?.data ?? cause?.response?._data ?? null
  if (status !== 409 || !state || typeof state !== 'object') return null
  const kind = state.conflict === 'in_progress' ? 'in_progress' : (state.conflict === 'stale' ? 'stale' : null)
  return kind ? { kind, state } : null
}

/**
 * «החלפת תבנית» starts a new form, so a written form not yet in the library is
 * asked about first, including one whose last change failed: what was written
 * before it is still there to lose.
 */
export function asksBeforeSwitch(generatedId, saveState) {
  return Boolean(generatedId) && saveState !== 'saved'
}

/** Whether the server keeps a revision of the form, so a message sent again is applied once. */
export function hasRevision(answer) {
  return Number.isInteger(answer?.revision)
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}

/**
 * The form while another turn on it runs: asked about every `interval` until it
 * is no longer generating, given up after `timeout` like a turn that never ended
 * (no status, so it reads as a passing load), stopped with `signal`. A look
 * that fails is not the end of the wait: the turn goes on on the server.
 */
export function waitWhileGenerating(fetchForm, { signal, interval = 3000, timeout = 90000 } = {}) {
  const started = Date.now()
  const late = () => Date.now() - started + interval > timeout
  const giveUp = () => Object.assign(new Error('The form is still being generated'), { status: 0 })
  const check = () => fetchForm({ signal })
    .then((form) => {
      if (form?.status !== 'generating') return form
      if (late()) throw giveUp()
      return pause(interval, signal).then(check)
    }, (cause) => {
      if (signal?.aborted || cause?.name === 'AbortError') throw cause
      if (late()) throw giveUp()
      return pause(interval, signal).then(check)
    })
  return check()
}
