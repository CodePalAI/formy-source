/**
 * "עין שנייה" — pure helpers the review screens share: how a verdict reads,
 * which pages sit large on the light table and which fold, the reading order
 * of marks, links for sending the agent message. No Vue, no fetch: unit
 * tested in test/unit/review-format.test.ts.
 */

export const VERDICTS = ['blocked', 'review', 'ready']

/** i18n key of a verdict word: `לא להגשה` · `לבדיקה לפני הגשה` · `מוכן להגשה`. */
export function verdictKey(verdict) {
  return VERDICTS.includes(verdict) ? `review.verdict.${verdict}` : 'review.verdict.pending'
}

/** Text and mark colour classes for a verdict, a severity or an owner, from the Formy palette. */
export function toneOf(value) {
  switch (value) {
    case 'blocked':
    case 'blocking':
      return 'blocking'
    case 'review':
      return 'review'
    case 'note':
      return 'note'
    case 'ready':
      return 'ready'
    default:
      return 'neutral'
  }
}

/**
 * The form chip: carrier · product · pages. An insurer the review could not
 * name with confidence is said plainly, never guessed.
 */
export function formParts(form, pageCount) {
  const known = Boolean(form?.known ?? (form?.carrier_he && (form?.confidence ?? 0) >= 0.6))
  return {
    known,
    carrier: form?.carrier_he || null,
    product: form?.product_he || null,
    version: form?.version || null,
    pages: Number(pageCount) || null,
    provisional: Boolean(form?.provisional),
  }
}

/** People worth a chip: named, the primary first; payer-only entries last. */
export function peopleChips(people = [], limit = 4) {
  const order = { policyholder: 0, primary: 1, second: 2, child: 10, payer: 30, other: 40 }
  return [...(people || [])]
    .filter((person) => (person?.name || '').trim() !== '')
    .sort((a, b) => ((order[a.role] ?? 40) + (a.role === 'child' ? Number(a.index) || 0 : 0)) - ((order[b.role] ?? 40) + (b.role === 'child' ? Number(b.index) || 0 : 0)))
    .filter((person, i, list) => list.findIndex((other) => other.name === person.name) === i)
    .slice(0, limit)
}

/** Open findings only: what the verdict and the marks are made of. */
export function openFindings(findings = []) {
  return (findings || []).filter((finding) => finding.status !== 'dismissed')
}

/** Whether a finding is a note (הערה): listed apart, never deciding. */
export function isNote(finding) {
  return finding?.severity === 'note'
}

/**
 * Every place a finding is marked: its locations when it has several (the
 * same rule and fix across people or pages), else its own page and box.
 */
export function placesOf(finding) {
  const locations = (finding?.locations || []).filter((place) => place?.page != null && Array.isArray(place.bbox))
  if (locations.length > 1) return locations
  return finding?.page != null && Array.isArray(finding.bbox) ? [{ page: finding.page, bbox: finding.bbox, label_he: finding.title_he }] : []
}

/**
 * The marks to draw on one page: one per place of each finding there, all
 * with the finding's number.
 */
export function marksOn(findings = [], page) {
  const marks = []
  for (const finding of findings) {
    placesOf(finding).forEach((place, i) => {
      if (place.page === page) marks.push({ key: `${finding.id}:${i}`, id: finding.id, number: finding.number, severity: finding.severity, seen: finding.seen, bbox: place.bbox })
    })
  }
  return marks
}

/**
 * Findings grouped by page in reading order; findings about the whole
 * proposal (no page) come first, under `page: null`.
 */
export function groupByPage(findings = []) {
  const groups = new Map()
  for (const finding of [...(findings || [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0))) {
    const key = finding.page ?? null
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(finding)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a - b))
    .map(([page, items]) => ({ page, findings: items }))
}

/** Per page: how many open blocking and review findings it carries. */
export function marksByPage(findings = []) {
  const marks = {}
  for (const finding of openFindings(findings)) {
    const pages = new Set([finding.page, ...placesOf(finding).map((place) => place.page)].filter((page) => page != null))
    for (const index of pages) {
      const page = (marks[index] ??= { blocking: 0, review: 0, note: 0 })
      if (finding.severity === 'blocking') page.blocking += 1
      else if (finding.severity === 'note') page.note += 1
      else page.review += 1
    }
  }
  return marks
}

/**
 * What the light table lays out: every page that carries a mark at reading
 * size, runs of clean pages folded into one slim stack. While the check is
 * still running nothing folds — a page not read yet is not known clean.
 *
 * @returns {Array<{type: 'page', index: number} | {type: 'fold', from: number, to: number}>}
 */
export function tableLayout(pageCount, marks = {}, { done = true } = {}) {
  const items = []
  const total = Number(pageCount) || 0
  let run = null
  for (let index = 1; index <= total; index++) {
    const marked = Boolean(marks[index]?.blocking || marks[index]?.review)
    if (!done || marked) {
      if (run) items.push(run)
      run = null
      items.push({ type: 'page', index })
    } else if (run) {
      run.to = index
    } else {
      run = { type: 'fold', from: index, to: index }
    }
  }
  if (run) items.push(run)
  return items
}

/**
 * Open findings in the order the course card lists them: the whole-proposal
 * ones first, then page by page, by number.
 */
export function readingOrder(findings = [], { notes = false } = {}) {
  const open = openFindings(findings)
  const main = groupByPage(open.filter((finding) => !isNote(finding))).flatMap((group) => group.findings)
  return notes ? [...main, ...groupByPage(open.filter(isNote)).flatMap((group) => group.findings)] : main
}

/** The next / previous open finding in reading order, wrapping around (notes only when shown). */
export function stepFinding(findings, currentId, delta, { notes = false } = {}) {
  const list = readingOrder(findings, { notes })
  if (list.length === 0) return null
  const at = list.findIndex((finding) => finding.id === currentId)
  if (at === -1) return delta >= 0 ? list[0] : list[list.length - 1]
  return list[(at + delta + list.length) % list.length]
}

/** A box [x0,y0,x1,y1] in 0..1000 as CSS percentages of its page. */
export function boxStyle(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return null
  const [x0, y0, x1, y1] = bbox.map(Number)
  return {
    left: `${x0 / 10}%`,
    top: `${y0 / 10}%`,
    width: `${Math.max(0.6, (x1 - x0) / 10)}%`,
    height: `${Math.max(0.6, (y1 - y0) / 10)}%`,
  }
}

/** The centre of a box in 0..1 of its page. */
export function boxCentre(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4) return { x: 0.5, y: 0.5 }
  return { x: (bbox[0] + bbox[2]) / 2000, y: (bbox[1] + bbox[3]) / 2000 }
}

/** A WhatsApp share link for the agent message (the person picks the chat). */
export function whatsappLink(message) {
  return `https://wa.me/?text=${encodeURIComponent(message || '')}`
}

/** A mail draft for the agent message. */
export function mailtoLink(subject, body) {
  return `mailto:?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`
}

/** Whether a document is still being checked. */
export function isProcessing(document) {
  return ['queued', 'processing'].includes(document?.status)
}

/** Which live sentence the strip shows: a key and its values, never invented. */
export function liveStage(document) {
  const progress = document?.progress || {}
  const total = Number(progress.pages_total) || Number(document?.file?.pages) || 0
  const done = Number(progress.pages_done) || 0
  switch (document?.stage) {
    case 'reading':
      return { key: total ? 'review.stage.drawing' : 'review.stage.reading', values: { total } }
    case 'identifying':
      return { key: 'review.stage.identifying', values: { total } }
    case 'checking':
      return done > 0
        ? { key: 'review.stage.checking', values: { done, total } }
        : { key: 'review.stage.checking_start', values: { total } }
    case 'reasoning':
      return { key: 'review.stage.reasoning', values: {} }
    case 'verifying':
      return progress.verifying
        ? { key: 'review.stage.verifying', values: { count: progress.verifying } }
        : { key: 'review.stage.reasoning', values: {} }
    case 'summarizing':
      return { key: 'review.stage.summarizing', values: {} }
    default:
      return { key: document?.status === 'queued' ? 'review.stage.queued' : 'review.stage.reading', values: {} }
  }
}

/** Bytes as a short Hebrew-friendly size. */
export function fileSize(bytes) {
  const n = Number(bytes) || 0
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

/** Checks grouped by section, failures and review points first inside each. */
export function checksBySection(checks = []) {
  const rank = { fail: 0, review: 1, pass: 2, na: 3 }
  const sections = new Map()
  for (const check of checks || []) {
    const key = check.section_he || ''
    if (!sections.has(key)) sections.set(key, [])
    sections.get(key).push(check)
  }
  return [...sections.entries()].map(([section, items]) => ({
    section,
    checks: items.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9)),
    passed: items.filter((check) => check.status === 'pass').length,
  }))
}

/**
 * The region an evidence crop shows: the finding's box with context around
 * it, in a calm landscape frame, kept inside the page. Returns the region in
 * 0..1000 page units, the box re-expressed inside that region, and the
 * frame's aspect in points.
 */
export function evidenceClip(bbox, pageWidth = 595, pageHeight = 842, { compact = false } = {}) {
  const W = Number(pageWidth) || 595
  const H = Number(pageHeight) || 842
  const [x0, y0, x1, y1] = Array.isArray(bbox) && bbox.length === 4 ? bbox.map(Number) : [400, 400, 600, 600]
  const bw = ((x1 - x0) / 1000) * W
  const bh = ((y1 - y0) / 1000) * H
  let cw = Math.max(bw * (compact ? 1.5 : 1.9), compact ? 110 : 170)
  let ch = Math.max(bh * (compact ? 1.9 : 2.6), cw * (compact ? 0.62 : 0.5))
  if (ch > cw * 1.1) cw = ch / 1.1
  cw = Math.min(cw, W)
  ch = Math.min(ch, H)
  const cx = ((x0 + x1) / 2000) * W
  const cy = ((y0 + y1) / 2000) * H
  const left = Math.min(Math.max(0, cx - cw / 2), W - cw)
  const top = Math.min(Math.max(0, cy - ch / 2), H - ch)
  const region = [left / W * 1000, top / H * 1000, (left + cw) / W * 1000, (top + ch) / H * 1000].map((v) => Math.round(v * 10) / 10)
  const rw = region[2] - region[0]
  const rh = region[3] - region[1]
  const box = [
    ((x0 - region[0]) / rw) * 1000,
    ((y0 - region[1]) / rh) * 1000,
    ((x1 - region[0]) / rw) * 1000,
    ((y1 - region[1]) / rh) * 1000,
  ]
  return { region, box, ratioW: Math.round(cw), ratioH: Math.round(ch) }
}

/** "לפני 3 דקות" / "3 minutes ago": a short relative time for the queue. */
export function relativeTime(iso, locale = 'he', now = Date.now()) {
  const at = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(at)) return ''
  const seconds = Math.round((at - now) / 1000)
  const format = new Intl.RelativeTimeFormat(locale === 'he' ? 'he' : 'en', { numeric: 'auto', style: 'short' })
  const abs = Math.abs(seconds)
  if (abs < 45) return format.format(0, 'second')
  if (abs < 45 * 60) return format.format(Math.round(seconds / 60), 'minute')
  if (abs < 22 * 3600) return format.format(Math.round(seconds / 3600), 'hour')
  if (abs < 7 * 86400) return format.format(Math.round(seconds / 86400), 'day')
  return new Date(at).toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'short' })
}

/** The queue filter tabs and what each asks the API for. */
export const QUEUE_FILTERS = [
  { key: 'all', query: {} },
  { key: 'blocked', query: { verdict: 'blocked' } },
  { key: 'review', query: { verdict: 'review' } },
  { key: 'ready', query: { verdict: 'ready' } },
  { key: 'processing', query: { status: 'processing' } },
  { key: 'failed', query: { status: 'failed' } },
]

/** Which dropped files can be sent, and which are refused here with the reason key. */
export function screenFiles(files, { maxFiles = 40, maxFileMb = 25 } = {}) {
  const accepted = []
  const rejected = []
  for (const file of Array.from(files || [])) {
    const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')
    if (!pdf) rejected.push({ name: file.name, reason: 'not_pdf' })
    else if (file.size > maxFileMb * 1024 * 1024) rejected.push({ name: file.name, reason: 'too_large' })
    else if (accepted.length >= maxFiles) rejected.push({ name: file.name, reason: 'too_many' })
    else accepted.push(file)
  }
  return { accepted, rejected }
}

/**
 * Hebrew text with Latin letters, digits and their punctuation in it, split
 * into runs so each Latin/number run can be isolated left-to-right: without
 * it "01/MM/YYYY" reads "MM/YYYY/01" and "+1" reads "1+" inside Hebrew.
 */
const LTR_RUN = /\+?[A-Za-z0-9](?:[A-Za-z0-9@._:/+\-–]*[A-Za-z0-9])?/g

export function ltrRuns(text) {
  const value = String(text ?? '')
  const parts = []
  let at = 0
  for (const match of value.matchAll(LTR_RUN)) {
    if (match.index > at) parts.push({ text: value.slice(at, match.index), ltr: false })
    parts.push({ text: match[0], ltr: true })
    at = match.index + match[0].length
  }
  if (at < value.length) parts.push({ text: value.slice(at), ltr: false })
  return parts
}
