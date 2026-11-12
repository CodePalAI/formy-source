/**
 * A workspace's templates, as "טופס חדש" shows and manages them. The API's
 * shapes (files: C's contract) are read here once, so the picker, a
 * template's page and the quick builder agree on names, states and regions.
 */

import { builderFields } from '~/lib/studio/quickTemplate'

/** The roles a file's blocks are read with, in the order a page has them (the legend lists them so). */
export const PART_KINDS = ['header', 'title', 'fixed_text', 'declaration', 'signatures', 'footer', 'placeholder']

/**
 * What a person can say a block is, with one click on the page: the file's
 * header or footer, its declaration or signatures, text that stays, or a
 * block left out of every form.
 */
export const ROLE_KINDS = ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore']

/**
 * What a block can be saved as: the API takes a person's six roles only, so
 * a block the engine read as a title (or a marker) goes back as fixed text.
 */
export function sendableKind(part, kind) {
  const allowed = part?.roles?.length ? part.roles : ROLE_KINDS
  return allowed.includes(kind) ? kind : 'fixed_text'
}

/** What a file is, as the API reads it: a letterhead to write into, or a whole form whose body is replaced. */
export const TEMPLATE_LAYOUTS = ['letterhead', 'full_form']

/** What a warning asks for: marking the area on the page, choosing a part, or nothing. */
export const WARNING_ACTIONS = ['mark_region', 'pick_part', 'none']

/** The shortest area the content can be given (a page fraction): anything thinner is a line, never an area. */
export const MIN_AREA_H = 0.02

function normalizeWarnings(list) {
  return (Array.isArray(list) ? list : [])
    .filter(warning => warning && typeof warning.text_he === 'string' && warning.text_he.trim())
    .map(warning => ({
      code: String(warning.code ?? ''),
      text: warning.text_he.trim(),
      // One block named, or several said once (`part_ids`): its action opens the first
      partId: warning.part_id ? String(warning.part_id) : (Array.isArray(warning.part_ids) && warning.part_ids.length ? String(warning.part_ids[0]) : null),
      action: WARNING_ACTIONS.includes(warning.action) ? warning.action : 'none',
      // Something to do something about, or only to know (said quietly)
      level: warning.level === 'info' ? 'info' : 'warning',
    }))
}

function normalizePart(part) {
  const known = [...PART_KINDS, 'ignore']
  const kind = known.includes(part?.kind) ? part.kind : 'fixed_text'
  return {
    id: String(part?.id ?? ''),
    kind,
    page: Number(part?.page) || 1,
    box: toBox(part?.box),
    // Said by the person on this page, or read from the file (what "כמו שזיהינו" goes back to)
    kindSource: part?.kind_source === 'person' ? 'person' : 'engine',
    engineKind: known.includes(part?.engine_kind) ? part.engine_kind : kind,
    // A person's mark the engine cannot apply yet: saved, and said so
    applied: part?.applied !== false,
    // The list or checklist it is one line of (0.5.3.6): a role given to one line is given to the list
    group: typeof part?.group === 'string' && part.group ? part.group : null,
    // The kinds that change the forms for this block (C's final): none for the file's own header and
    // footer, which stay exactly as they are; null from an API that does not say (every role offered)
    roles: Array.isArray(part?.roles) ? part.roles.filter(role => ROLE_KINDS.includes(role)) : null,
    // A logo or emblem block at the top of the body (0.5.3.9): part of the file's letterhead, kept in every form
    letterhead: part?.letterhead === true,
  }
}

function toBox(box) {
  if (!box || typeof box !== 'object') return null
  const value = ['x', 'y', 'w', 'h'].map(key => Number(box[key]))
  return value.every(Number.isFinite) ? { x: value[0], y: value[1], w: value[2], h: value[3] } : null
}

function toRegion(region) {
  if (!region || typeof region !== 'object') return null
  const boxValue = toBox(region.box)
  if (!boxValue) return null
  // A region chosen as a part ("before this block", or the marker itself) says which; one on a page
  // after the file's own (`new_page`) has no image to draw it on.
  return { page: Number(region.page) || 1, box: boxValue, partId: region.part_id ? String(region.part_id) : null, newPage: region.new_page === true }
}

/**
 * The «[[תוכן הטופס]]» marker a file may carry: a `placeholder` part, or
 * (from an API that names it fixed text) the part the suggestion fills in
 * place of. Never fixed text: the content replaces it, and once the content
 * goes elsewhere the engine deletes it from every form.
 */
function markMarkers(parts, suggested) {
  return parts.map((part) => {
    if (part.kind === 'placeholder') return part
    const isSuggestedBox = suggested && regionShape(suggested) === 'box' && !PROTECTED_KINDS.includes(part.kind)
      && sameRegion({ page: part.page, box: part.box }, suggested)
    return isSuggestedBox ? { ...part, kind: 'placeholder' } : part
  })
}

export function normalizeTemplate(raw) {
  if (!raw || typeof raw !== 'object' || raw.id === undefined || raw.id === null) return null
  const suggestedRegion = toRegion(raw.suggested_region)
  return {
    id: String(raw.id),
    name: String(raw.name_he ?? raw.name ?? '').trim(),
    description: raw.description ?? '',
    kind: ['word', 'quick', 'formy'].includes(raw.kind) ? raw.kind : 'quick',
    isDefault: raw.is_default === true,
    status: ['analyzing', 'ready', 'failed'].includes(raw.status) ? raw.status : 'ready',
    thumbnailUrl: raw.thumbnail_url ?? null,
    updatedAt: raw.updated_at ?? null,
    pages: (Array.isArray(raw.pages) ? raw.pages : [])
      .filter(page => page?.url)
      .map(page => ({ page: Number(page.page) || 1, url: page.url, width: Number(page.width) || null, height: Number(page.height) || null })),
    // An empty line is white space on the page: nothing to name or to put the content before.
    parts: markMarkers((Array.isArray(raw.parts) ? raw.parts : [])
      .filter(part => part?.kind !== 'empty')
      .map(normalizePart)
      .filter(part => part.id && part.box), suggestedRegion),
    contentRegion: toRegion(raw.content_region),
    suggestedRegion,
    layout: TEMPLATE_LAYOUTS.includes(raw.layout) ? raw.layout : null,
    warnings: normalizeWarnings(raw.warnings),
    // Whether the engine leaves a block out, or prints a body block as the header or footer (absent: it does)
    partKindsApplied: raw.part_kinds_applied !== false,
    // The body between the file's header and footer, as the reading measures it (for «כל הגוף שבין הכותרות»)
    bodyArea: toRegion(raw.body_area),
    error: raw.error_he ?? null,
    // What the reading noticed in the file ("עמוד 1 מתוך 4" typed as text, and the like).
    notes: (Array.isArray(raw.notes_he) ? raw.notes_he : []).filter(note => typeof note === 'string' && note.trim()),
    settings: raw.settings ?? null,
    // The builder's own fields (null for a Word template, and for a template the builder did not make;
    // only a template's page has them, the list does not).
    quick: raw.quick && typeof raw.quick === 'object' ? raw.quick : null,
    // An organisation's own template from before kinds (seeded for it): it reads as "quick", but no builder made it.
    legacy: raw.legacy === true || raw.is_legacy === true,
    sourceFormat: ['doc', 'docx'].includes(raw.source_format) ? raw.source_format : null,
  }
}

/** The default first, then the newest; a template that failed last. */
export function orderTemplates(templates = []) {
  const rank = template => (template.status === 'failed' ? 2 : (template.isDefault ? 0 : 1))
  return [...templates].sort((a, b) => rank(a) - rank(b) || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
}

/** The list from `GET /templates` (`{ data }`), ordered. */
export function normalizeTemplates(response) {
  const list = Array.isArray(response?.data) ? response.data : (Array.isArray(response?.templates) ? response.templates : [])
  return orderTemplates(list.map(normalizeTemplate).filter(Boolean))
}

/** Whether two regions are the same place on the same page (a part chosen is its own region). */
export function sameRegion(a, b) {
  if (!a || !b || a.page !== b.page) return false
  return ['x', 'y', 'w', 'h'].every(key => Math.abs(a.box[key] - b.box[key]) < 0.002)
}

/**
 * Where the content can go: before any block of the page's body (a
 * declaration or the signatures included), or in place of the marker. The
 * header and the footer are the file's own and take nothing.
 */
export const TARGET_KINDS = ['title', 'fixed_text', 'declaration', 'signatures', 'placeholder']

export function isContentTarget(part) {
  return TARGET_KINDS.includes(part?.kind)
}

/**
 * How the content's place shows: the engine inserts it between blocks (a
 * thin band where it goes, drawn as a line), or writes it in place of the
 * marker paragraph or in a region drawn by hand (a box it fills).
 */
export const LINE_MAX_HEIGHT = 0.012

export function regionShape(region) {
  if (!region?.box) return null
  return region.insertion || region.box.h < LINE_MAX_HEIGHT ? 'line' : 'box'
}

/**
 * Where a form can start on a page: before any block of its body, or after
 * the last. The engine writes the form from one of these on to the footer,
 * whatever a frame's height says.
 */
export function insertTops(parts, page) {
  const body = (parts ?? []).filter(part => part.page === page && part.box && !['header', 'footer'].includes(part.kind))
  const tops = body.map(part => part.box.y)
  if (body.length) tops.push(Math.max(...body.map(part => part.box.y + part.box.h)))
  // Never above or inside the letterhead at the top of the body: the form starts under it
  const letterheads = body.filter(part => part.letterhead)
  // (a block that starts a hair inside the letterhead's box, as the engine measures them, is still under it)
  const floor = letterheads.length ? Math.max(...letterheads.map(part => part.box.y + part.box.h)) - 0.004 : 0
  return [...new Set(tops.filter(y => y >= floor).map(y => Math.round(y * 10000) / 10000))].sort((a, b) => a - b)
}

/** Where a form runs to on a page: its footer's top, or the end of the page's body. */
export function frameBottom(parts, page) {
  const footers = (parts ?? []).filter(part => part.page === page && part.box && part.kind === 'footer')
  return footers.length ? Math.min(...footers.map(part => part.box.y)) - 0.008 : 0.94
}

/** The frame's top sits this far above the block the form starts at, clear of its text. */
const FRAME_LEAD = 0.006

/**
 * The frame as the engine honours it: its top at the nearest place the form
 * can start, and on down to the footer. Its height is never a promise the
 * engine does not keep.
 */
export function honestArea(parts, page, box) {
  const tops = insertTops(parts, page)
  const nearest = tops.length ? tops.reduce((best, y) => (Math.abs(y - box.y) < Math.abs(best - box.y) ? y : best), tops[0]) : box.y
  // Clear of the block's text, but never up onto what ends right above it: the header, or the line before
  const endsAbove = (parts ?? [])
    .filter(part => part.page === page && part.box && part.kind !== 'footer' && part.box.y + part.box.h <= nearest + 0.001)
    .map(part => part.box.y + part.box.h)
  // Nor into what every form keeps above it (the header, the logo and details), however their boxes overlap the next line's
  const keptAbove = (parts ?? [])
    .filter(part => part.page === page && part.box && (part.kind === 'header' || part.letterhead) && part.box.y < nearest)
    .map(part => part.box.y + part.box.h)
  // No place to start from on the page: the top is the one given, with no lead, so the
  // frame honoured again (on every load, and saved back) stays put instead of creeping up
  const lead = tops.length ? FRAME_LEAD : 0
  const top = Math.max(0, nearest - lead, ...endsAbove, ...keptAbove)
  const bottom = Math.max(top + 0.03, frameBottom(parts, page))
  return { x: box.x, y: top, w: box.w, h: bottom - top }
}

/** The previous (-1) or next (1) place a form can start from a frame's top; undefined past either end. */
export function steppedTop(parts, page, box, direction) {
  const tops = insertTops(parts, page)
  if (!tops.length) return undefined
  // The place whose frame is the one drawn (its top can sit under a kept band, not at the place itself)
  const drawn = tops.map(y => honestArea(parts, page, { ...box, y }).y)
  let index = 0
  drawn.forEach((y, i) => {
    if (Math.abs(y - box.y) < Math.abs(drawn[index] - box.y)) index = i
  })
  // Places that snap to the same top (under a band reaching over them) are one stop: the step goes
  // on to the first that draws the frame elsewhere, or ↓ would land where it is, again and again
  for (let i = index + direction; i >= 0 && i < tops.length; i += direction) {
    if (Math.abs(drawn[i] - drawn[index]) > 0.0005) return tops[i]
  }
  return undefined
}

/**
 * A block a person said to keep as text: the area never writes over it, and
 * it is not said to be left outside. Not one put back as text only because
 * the area moved off it (`restored`, this visit's).
 */
export function keptByPerson(part, restored = new Set()) {
  return part?.kind === 'fixed_text' && part.kindSource === 'person' && !restored.has(part.id)
}

/**
 * The bands the Word file has of its own: its header and footer parts (the
 * ones the API offers no role, kept in every form). An older reading with no
 * roles: any part the engine read as one.
 */
export function ownBands(parts) {
  const has = kind => (parts ?? []).some(part => part.engineKind === kind && (!Array.isArray(part.roles) || !part.roles.length))
  return { header: has('header'), footer: has('footer') }
}

/** Whether a page has a footer of its own: a frame runs to it, or else to the page's end. */
export function pageHasFooter(parts, page) {
  return (parts ?? []).some(part => part.page === page && part.box && part.kind === 'footer')
}

/**
 * A block that ends above the body the engine reads (the letterhead at the
 * top of a form's page, 0.5.3.9): not the body's, so never said to be left
 * outside the frame.
 */
export function aboveBody(part, body) {
  return Boolean(body?.box && part?.box && part.page === body.page && part.box.y + part.box.h <= body.box.y + 0.004)
}

/** The body's own blocks: what a whole form replaces. */
export const BODY_KINDS = ['title', 'fixed_text', 'placeholder']

/**
 * «כל הגוף שבין הכותרות» on a whole form: the body of its other pages is left
 * out too. A choice, like a person's, not something the area covers, so a
 * later move of the area (a drag, ↓) never puts it back. `skip` keeps out
 * what is not the choice's to change.
 */
export function bodyChoiceIgnores(parts, bodyPage, { skip = () => false } = {}) {
  return (parts ?? []).filter(part => part.page !== bodyPage && BODY_KINDS.includes(part.kind) && !skip(part)).map(part => part.id)
}

/**
 * The blocks a save changes: a person's choice as it is; a block the area
 * covers is left out (`ignoredNow`, the area's); one the area left out and no
 * longer covers comes back as the engine read it. Nothing else moves.
 */
export function correctionParts(parts, { overrides = new Map(), covered = new Set(), autoIgnored = new Set() } = {}) {
  const changes = []
  const ignoredNow = []
  for (const part of parts ?? []) {
    const explicit = overrides.get(part.id)
    let wanted = explicit ?? part.kind
    if (explicit === undefined) {
      if (covered.has(part.id) && part.kind !== 'ignore') {
        wanted = 'ignore'
        ignoredNow.push(part.id)
      }
      else if (!covered.has(part.id) && autoIgnored.has(part.id) && part.kind === 'ignore') wanted = part.engineKind
    }
    if (wanted !== part.kind) changes.push({ id: part.id, kind: sendableKind(part, wanted) })
  }
  return { changes, ignoredNow }
}

/**
 * «מה מצאנו בקובץ»: every kind the file has, in page order (the
 * organisation's logo and details in the body come under its header), with
 * how many stretches of it there are. `counts`: kind → stretches.
 */
export function legendKinds(counts) {
  const order = ['header', 'letterhead', ...PART_KINDS.filter(kind => kind !== 'header' && kind !== 'placeholder'), 'ignore']
  return order.filter(kind => counts.has(kind)).map(kind => ({ kind, count: counts.get(kind) }))
}

/**
 * What a whole form keeps in every new form, in page order, and how its body
 * is named. Kept: its own header and footer as the Word file has them (`bands`,
 * `header`, `footer`), the organisation's logo and details at the top of its
 * body (0.5.3.9's `letterhead`), and its declaration and signatures, which the
 * form goes in before. The rest is «שאר הגוף» when something of the body is
 * kept, else «הגוף שלו». The button and its announcement are named by what
 * bounds the body: the logo and details when there are, else the bands.
 */
export function bodyWords(parts) {
  const { header, footer } = ownBands(parts)
  const letterhead = (parts ?? []).some(part => part.letterhead)
  const kinds = new Set((parts ?? []).map(part => part.kind))
  const kept = []
  if (header || footer) kept.push(header && footer ? 'bands' : header ? 'header' : 'footer')
  if (letterhead) kept.push('letterhead')
  const ending = kinds.has('declaration') && kinds.has('signatures') ? 'declaration_signatures' : kinds.has('declaration') ? 'declaration' : kinds.has('signatures') ? 'signatures' : null
  if (ending) kept.push(ending)
  const bands = header && footer ? '' : header ? '_header' : footer ? '_footer' : '_none'
  return {
    kept,
    rest: letterhead || ending ? 'rest' : 'whole',
    useBody: letterhead ? 'use_body_letterhead' : `use_body${bands}`,
    areaBody: letterhead ? 'area_body_letterhead' : `area_body${bands}`,
  }
}

/**
 * How far down its name a label's rule runs (px): at the middle of what it
 * names when that is a thin strip (a Word header of a line), else 8px.
 */
export function leaderOffset(label, pageHeight) {
  if (!Number.isFinite(label?.mid) || !pageHeight) return 8
  return Math.min(8, Math.max(3, Math.round(label.mid * pageHeight) - label.top))
}

/**
 * One outline around the organisation's logo and details at the top of a page's
 * body: from its first block's top to its last's bottom (never below, where the
 * form starts), across the page's text and half into each margin, since a
 * logo's table can reach past the text. Null on a page without them.
 *
 * Where it meets the file's header just over it (`underHeader`) or the next
 * block just under it (`abovePart`), its line is drawn inside its box, clear
 * of theirs; its bottom never reaches past the next block's top, whatever the
 * engine's boxes overlap.
 */
export function letterheadOutline(parts, page, pad = 0.025) {
  const onPage = (parts ?? []).filter(part => part.page === page && part.box)
  const marks = onPage.filter(part => part.letterhead)
  if (!marks.length) return null
  // Out into each margin by half of it (at least `pad`): a logo's table often reaches past the text
  const left = Math.min(...onPage.map(part => part.box.x))
  const right = Math.max(...onPage.map(part => part.box.x + part.box.w))
  const x = Math.max(0.005, left - Math.max(pad, left / 2))
  const end = Math.min(0.995, right + Math.max(pad, (1 - right) / 2))
  const first = Math.min(...marks.map(part => part.box.y))
  const last = Math.max(...marks.map(part => part.box.y + part.box.h))
  // A little room above it, but never up into the file's own header just over it (however their boxes overlap)
  const headerEnds = onPage.filter(part => part.kind === 'header' && part.box.y < first).map(part => part.box.y + part.box.h)
  const top = Math.max(0, first - 0.004, ...headerEnds)
  // The next block of the body, when it starts right under it (or inside its box, as the engine measures)
  const nextTops = onPage
    .filter(part => !part.letterhead && !['header', 'footer'].includes(part.kind) && part.box.y > first && part.box.y < last + 0.008)
    .map(part => part.box.y)
  const bottom = nextTops.length ? Math.min(last, ...nextTops) : last
  return {
    key: `letterhead-${page}`,
    partIds: marks.map(part => part.id),
    box: { x, y: top, w: end - x, h: Math.max(0.005, bottom - top) },
    underHeader: headerEnds.some(end => end >= first - 0.004),
    abovePart: nextTops.length > 0,
  }
}

/** Roles a whole list takes at once: a list is one header, footer, declaration or signatures block. */
const GROUP_ROLES = ['header', 'footer', 'declaration', 'signatures']

/**
 * The blocks a role goes to: a list's lines all together for a role the
 * list takes as one, and only the line picked to leave it out or keep it as
 * text (the fax line out of a contact list).
 */
export function roleMembers(parts, part, kind) {
  if (!part?.group || !GROUP_ROLES.includes(kind)) return [part]
  return (parts ?? []).filter(entry => entry.group === part.group && entry.page === part.page)
}

/** Blocks the content never replaces: it always goes just before them. */
export const PROTECTED_KINDS = ['declaration', 'signatures', 'header', 'footer']

/**
 * Where the content goes for a part picked: in place of the marker (the
 * suggested box), or just before the block. A declaration or the signatures
 * are never replaced, whatever the suggestion says.
 */
export function regionForPart(part, suggested = null) {
  const own = { page: part.page, box: part.box }
  // The marker is the one block the content takes the place of.
  if (part.kind === 'placeholder') return own
  if (!PROTECTED_KINDS.includes(part.kind) && suggested && regionShape(suggested) === 'box' && sameRegion(own, suggested)) return own
  return { page: part.page, box: { x: part.box.x, y: Math.max(0, part.box.y - 0.004), w: part.box.w, h: 0.006 }, insertion: true }
}

/** The part the content is at now: the marker it replaces, or the block it goes just before. */
export function currentPartId(parts = [], region = null, explicitId = null) {
  if (explicitId && parts.some(part => part.id === explicitId)) return explicitId
  if (!region?.box) return null
  const onPage = parts.filter(part => part.page === region.page)
  if (regionShape(region) === 'box') return onPage.find(part => sameRegion({ page: part.page, box: part.box }, region))?.id ?? null
  const line = region.box.y + region.box.h / 2
  let best = null
  for (const part of onPage) {
    const gap = part.box.y - line
    if (gap >= -0.01 && gap < 0.03 && (!best || gap < best.gap)) best = { id: part.id, gap }
  }
  return best?.id ?? null
}

/**
 * A page's parts in stretches of one kind, top to bottom, each with the box
 * around it and one label; a stretch ends at another kind, or where the
 * content starts. The marker the content replaces is left out: the
 * content's own box shows it.
 */
export function partGroups(parts = [], page = 1, region = null) {
  const onPage = region?.page === page
  const replaced = onPage && regionShape(region) === 'box' ? region : null
  // Where the content goes splits a stretch: the line it starts at, or the marker it replaces.
  const startsAt = onPage && regionShape(region) === 'line' ? region.box.y + region.box.h / 2 : (replaced ? replaced.box.y : null)
  const list = parts
    .filter(part => part.page === page && !(replaced && sameRegion({ page, box: part.box }, replaced)))
    .sort((a, b) => a.box.y - b.box.y)
  const groups = []
  for (const part of list) {
    // A letterhead block in the body is named as the letterhead, apart from the text under it
    const kind = part.letterhead ? 'letterhead' : part.kind
    const last = groups[groups.length - 1]
    const lastBottom = last ? last.box.y + last.box.h : 0
    const splitByStart = startsAt !== null && last && last.box.y < startsAt && part.box.y >= startsAt - 0.004
    if (last && last.kind === kind && !splitByStart) {
      const x = Math.min(last.box.x, part.box.x)
      const right = Math.max(last.box.x + last.box.w, part.box.x + part.box.w)
      const bottom = Math.max(lastBottom, part.box.y + part.box.h)
      last.box = { x, y: last.box.y, w: right - x, h: bottom - last.box.y }
      last.partIds.push(part.id)
    } else {
      groups.push({ key: part.id, kind, box: { ...part.box }, partIds: [part.id] })
    }
  }
  return groups
}

/**
 * A movable block's clickable area: the block, grown into the space around
 * it, at most halfway to its neighbours (a line of text is a thin target).
 */
export function hitBoxes(targets = [], grow = 0.012) {
  const sorted = [...targets].sort((a, b) => a.box.y - b.box.y)
  return sorted.map((part, index) => {
    const before = sorted[index - 1]
    const after = sorted[index + 1]
    const top = part.box.y
    const bottom = part.box.y + part.box.h
    const reachUp = before ? Math.max(top - grow, (before.box.y + before.box.h + top) / 2) : top - grow
    const reachDown = after ? Math.min(bottom + grow, (bottom + after.box.y) / 2) : bottom + grow
    const y = Math.max(0, Math.min(reachUp, top))
    const end = Math.min(1, Math.max(reachDown, bottom))
    return { part, box: { x: part.box.x, y, w: part.box.w, h: end - y } }
  })
}

/**
 * Labels beside a page, each level with the top of what it names, pushed
 * down only as far as the label above needs. Heights and the result in
 * pixels; `y` a fraction of the page.
 */
export function stackLabels(items = [], pageHeight = 0, gap = 3) {
  let floor = Number.NEGATIVE_INFINITY
  return [...items]
    .sort((a, b) => a.y - b.y)
    .map((item) => {
      const top = Math.max(Math.round(item.y * pageHeight) - 2, floor)
      floor = top + item.height + gap
      return { ...item, top }
    })
}

/** Where the content goes now: the region chosen, or the one suggested. */
export function currentRegion(template) {
  return template?.contentRegion ?? template?.suggestedRegion ?? null
}

/** Whether a part lies within a region (it is then written over, so it is drawn as part of it). */
export function partWithin(part, region) {
  if (!part?.box || !region?.box || part.page !== region.page) return false
  const a = part.box
  const b = region.box
  const slack = 0.004
  return a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.w <= b.x + b.w + slack && a.y + a.h <= b.y + b.h + slack
}

export const QUICK_LINES_MAX = 3

/**
 * Whether the quick builder made a template: its kind, and not an
 * organisation's own template seeded before kinds (`legacy`), which reads
 * as "quick" too. The list knows this as well as a template's page does.
 */
export function builderMade(template) {
  return template?.kind === 'quick' && !template.legacy
}

/**
 * A builder template's fields (the API's `quick`, on a template's page);
 * null for a template made any other way. A template from before the
 * builder is never opened in it: saving there would replace its look.
 */
export function quickFields(template) {
  if (!builderMade(template)) return null
  const quick = template.quick
  if (!quick || typeof quick !== 'object') return null
  // Every field of the builder, its look included (a missing one from the default style)
  return {
    ...builderFields(quick),
    logo_url: quick.logo_url ?? null,
    header_image_url: quick.header_image_url ?? null,
    footer_image_url: quick.footer_image_url ?? null,
    describe_available: quick.describe_available === true,
  }
}

/** What the builder sends: empty lines left out, the logo described by the organisation's name. */
export function quickPayload(fields = {}) {
  const orgName = String(fields.org_name_he ?? '').trim()
  return {
    org_name_he: orgName,
    logo_asset_id: fields.logo_asset_id ?? null,
    logo_alt_he: fields.logo_asset_id ? (String(fields.logo_alt_he ?? '').trim() || orgName || undefined) : undefined,
    lines: (fields.lines ?? []).map(line => String(line ?? '').trim()).filter(Boolean).slice(0, QUICK_LINES_MAX),
    footer_he: String(fields.footer_he ?? '').trim(),
    declaration_he: String(fields.declaration_he ?? '').trim(),
  }
}

export const WORD_MAX_BYTES = 25 * 1024 * 1024
export const LOGO_MAX_BYTES = 2 * 1024 * 1024
export const WORD_ACCEPT = '.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const LOGO_ACCEPT = '.png,.jpg,.jpeg,image/png,image/jpeg'

/** A template's first name, from its file: no extension, no download copy's «(1)», no underscores. */
export function templateNameFromFile(name) {
  return String(name ?? '')
    .replace(/\.[^.]+$/, '')
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Why a file cannot be a Word template (an i18n key under studio.templates), or null. */
export function wordFileProblem(file) {
  if (!file) return 'upload_none'
  if (!/\.docx?$/i.test(String(file.name ?? ''))) return 'upload_not_word'
  if (Number(file.size) > WORD_MAX_BYTES) return 'upload_too_big'
  if (Number(file.size) === 0) return 'upload_empty'
  return null
}

/** Why a file cannot be a logo (an i18n key under studio.templates), or null. */
export function logoFileProblem(file) {
  if (!file) return 'quick_logo_none'
  if (!/\.(png|jpe?g)$/i.test(String(file.name ?? '')) && !/^image\/(png|jpeg)$/.test(String(file.type ?? ''))) return 'quick_logo_not_image'
  if (Number(file.size) > LOGO_MAX_BYTES) return 'quick_logo_too_big'
  return null
}

/** The smallest box worth calling a region, as a fraction of the page: anything less was a click. */
export const MIN_DRAWN = 0.04

/** A box from two corners dragged on a page (fractions), or null for a drag too small to mean one. */
export function boxBetween(a, b) {
  const clamp = value => Math.max(0, Math.min(1, value))
  const x1 = clamp(Math.min(a.x, b.x))
  const y1 = clamp(Math.min(a.y, b.y))
  const x2 = clamp(Math.max(a.x, b.x))
  const y2 = clamp(Math.max(a.y, b.y))
  if (x2 - x1 < MIN_DRAWN || y2 - y1 < MIN_DRAWN) return null
  const round = value => Math.round(value * 10000) / 10000
  return { x: round(x1), y: round(y1), w: round(x2 - x1), h: round(y2 - y1) }
}

/**
 * The kind a card names (an i18n key under studio.templates), or null. An
 * organisation's own template, seeded for it before kinds, reads as "quick"
 * but is simply its template: only one the builder made is named so.
 */
export function kindLabelKey(template) {
  if (!template) return null
  if (template.kind === 'word') return 'kind_word'
  if (template.kind === 'formy') return 'kind_formy'
  return builderMade(template) ? 'kind_quick' : null
}

/**
 * Where a template writes a form's content, as saved: a part chosen (just
 * before it, or in place of the marker), a region drawn, or the suggestion.
 */
export function contentRegionOf(template) {
  if (!template) return null
  const saved = template.contentRegion
  const part = saved?.partId ? (template.parts ?? []).find(entry => entry.id === saved.partId) : null
  if (part) return regionForPart(part, template.suggestedRegion)
  return saved ?? template.suggestedRegion ?? null
}

/**
 * Where an insertion's marker sits: in the middle of the white space between
 * the block above and the block the content goes before, when there is room
 * for it, so it covers no text; else on the engine's own line.
 */
export function insertionY(region, parts = [], room = 0.012) {
  if (!region?.box) return null
  const line = region.box.y + region.box.h / 2
  const onPage = parts.filter(part => part.page === region.page && part.box)
  const below = onPage
    .filter(part => part.box.y >= line - 0.01)
    .sort((a, b) => a.box.y - b.box.y)[0]
  const above = onPage
    .filter(part => part !== below && part.box.y + part.box.h <= line + 0.01)
    .sort((a, b) => (b.box.y + b.box.h) - (a.box.y + a.box.h))[0]
  if (above && below) {
    const top = above.box.y + above.box.h
    const bottom = below.box.y
    if (bottom - top > room) return (top + bottom) / 2
  }
  return line
}

/**
 * The suggestion worth showing as where the form goes: an area of the page
 * (the file's marker, or a free stretch of its body). A line between blocks,
 * or a strip too thin to write in, is no area: the person marks one instead.
 */
export function usableSuggestion(region) {
  if (!region?.box || region.insertion) return null
  return region.box.h >= MIN_AREA_H ? region : null
}

/** The body of a page: below its header and above its footer, across the text's width. */
export function bodyArea(parts = [], page = 1) {
  const onPage = parts.filter(part => part.page === page && part.box)
  if (!onPage.length) return null
  const headers = onPage.filter(part => part.kind === 'header')
  const footers = onPage.filter(part => part.kind === 'footer')
  const body = onPage.filter(part => !['header', 'footer'].includes(part.kind))
  const top = headers.length ? Math.max(...headers.map(part => part.box.y + part.box.h)) + 0.008 : 0.06
  const bottom = footers.length ? Math.min(...footers.map(part => part.box.y)) - 0.008 : 0.94
  const left = body.length ? Math.min(...body.map(part => part.box.x)) : 0.08
  const right = body.length ? Math.max(...body.map(part => part.box.x + part.box.w)) : 0.92
  if (bottom - top < 0.05 || right - left < 0.2) return null
  const round = value => Math.round(value * 10000) / 10000
  return { page, box: { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) } }
}

/**
 * Blocks the content area writes over: the body's, more than half their height
 * inside it. Never the file's protected ones, nor what follows the form after
 * a kept declaration or signatures (`keptInArea`).
 */
export function partsCovered(parts = [], area = null, { trailing = true } = {}) {
  if (!area?.box || regionShape(area) !== 'box') return []
  const { x, y, w, h } = area.box
  const kept = new Set(keptInArea(parts, area, { trailing }))
  return parts.filter((part) => {
    if (part.page !== area.page || !part.box || PROTECTED_KINDS.includes(part.kind) || part.letterhead || kept.has(part)) return false
    const overlapY = Math.min(y + h, part.box.y + part.box.h) - Math.max(y, part.box.y)
    const overlapX = Math.min(x + w, part.box.x + part.box.w) - Math.max(x, part.box.x)
    return overlapX > 0 && overlapY >= part.box.h * 0.5
  })
}

/**
 * The parts inside the area on its page that follow the form: its declaration
 * and signatures, and, on a letterhead, whatever the file has after the first
 * of them (the line under the signatures, «את הטופס יש להגיש…»). Every form
 * keeps them, after the form, as in the file (they are never written over), so
 * the page draws them above the frame and the card says they follow the form.
 * A whole form (`trailing` false): the body after them is the old form's, and
 * the new form takes its place; only the declaration and signatures stay.
 */
export function keptInArea(parts = [], area = null, { trailing = true } = {}) {
  if (!area?.box || regionShape(area) !== 'box') return []
  const { y, h } = area.box
  // Only what starts inside the frame (from its top, less a sliver, as frameOverlaps reads it):
  // a declaration above the frame that reaches into it comes before the form, not after
  const inFrame = part => part.page === area.page && part.box && part.box.y >= y - 0.004 && part.box.y < y + h
  const anchors = parts.filter(part => inFrame(part) && ['declaration', 'signatures'].includes(part.kind))
  if (!anchors.length || !trailing) return anchors
  const from = Math.min(...anchors.map(part => part.box.y)) - 0.004
  return parts.filter(part => inFrame(part) && part.box.y >= from && !['header', 'footer', 'placeholder'].includes(part.kind) && !part.letterhead)
}

/** The least height (a fraction of the page) a body run needs to be framed at all: about one line, so a sliver is passed over. */
const SAMPLE_FRAME_MIN_HEIGHT = 0.012
/**
 * The height from which a body run holds the form's content, not its heading
 * alone: the title is one line (0.0229 in engine 0.5.3.16's technion render),
 * two at most about 0.046; the title with one section and its first row is
 * about 0.096, and the first run of every real render read is at least 0.19.
 */
const SAMPLE_FRAME_CONTENT_HEIGHT = 0.06

/**
 * Where the sample form's content landed, framed on the template's sample:
 * the body the engine drew (`parts` of kind `body`, as `POST /templates/{id}/test`
 * gives them: on our own page, and in a Word template from engine 0.5.3.16,
 * where they are only the form's own, never the template's text), as
 * fractions from the page's top-left. Its first run down the pages that holds
 * the form's content: a Word template's flow can leave the form's title alone
 * at the foot of a page, its sections on the next (technion), and that run is
 * passed over for the one that follows. With no run that tall (a very short
 * form), its first run at least a line tall. The approvals after the
 * signatures are a later body run, so the frame never spans the signatures.
 * Null when the engine does not say where (a Word template's sample from an
 * engine before 0.5.3.16), and the sample shows unframed.
 */
export function sampleFrame(response) {
  const body = (Array.isArray(response?.parts) ? response.parts : [])
    .filter(part => part?.kind === 'body' && part.box && ['x', 'y', 'w', 'h'].every(key => Number.isFinite(Number(part.box[key]))))
    .map(part => ({ page: Number(part.page) || 1, box: Object.fromEntries(['x', 'y', 'w', 'h'].map(key => [key, Number(part.box[key])])) }))
    .filter(part => part.box.h >= SAMPLE_FRAME_MIN_HEIGHT)
    .sort((a, b) => a.page - b.page || a.box.y - b.box.y)
  return body.find(part => part.box.h >= SAMPLE_FRAME_CONTENT_HEIGHT) ?? body[0] ?? null
}

/** What the card says follows the form: the declaration, the signatures, or both. */
export function keptAfterKey(parts = []) {
  const kinds = new Set(parts.map(part => part.kind))
  if (kinds.has('declaration') && kinds.has('signatures')) return 'declaration_signatures'
  if (kinds.has('declaration')) return 'declaration'
  if (kinds.has('signatures')) return 'signatures'
  return null
}

/** A box kept on its page and at least the shortest area tall (fractions, rounded). */
export function clampArea(box) {
  const round = value => Math.round(value * 10000) / 10000
  const w = Math.min(1, Math.max(0.1, box.w))
  const h = Math.min(1, Math.max(MIN_AREA_H * 1.5, box.h))
  const x = Math.min(1 - w, Math.max(0, box.x))
  const y = Math.min(1 - h, Math.max(0, box.y))
  return { x: round(x), y: round(y), w: round(w), h: round(h) }
}

/**
 * C's refusal for a whole form with no place marked yet (422
 * `code: "region_needed"`): not a failure, a step to take. The server's own
 * sentence when it gives one.
 */
export function regionNeeded(cause) {
  const status = Number(cause?.status ?? cause?.statusCode ?? cause?.response?.status ?? 0)
  const data = cause?.data ?? cause?.response?._data ?? cause?.response?.data ?? null
  if (status !== 422 || data?.code !== 'region_needed') return null
  return { message: typeof data.message === 'string' ? data.message : '' }
}
