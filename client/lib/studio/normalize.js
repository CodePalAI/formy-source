/**
 * The studio API's shapes, read once.
 *
 * The client and the API were built in parallel against one written contract.
 * Everything that could plausibly arrive in two forms — Laravel's bare
 * paginator or a resource collection, a question as a string or an object, a
 * single record wrapped or not — is settled here, so components read one shape
 * and a contract change is a change to this file.
 */
import { straightQuotes } from './format'


const RUN_COUNT_KEYS = ['total', 'done', 'green', 'yellow', 'red', 'unchanged', 'approved', 'rejected', 'rolled_back', 'skipped', 'awaiting_review']

function toNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

/** `{ run: {...} }` or the run itself. */
export function unwrap(response, key) {
  if (response && typeof response === 'object' && response[key] && typeof response[key] === 'object') {
    return response[key]
  }
  return response ?? null
}

/** Laravel paginator, resource collection, or a plain array. */
export function normalizePage(response) {
  if (Array.isArray(response)) {
    return { items: response, total: response.length, page: 1, lastPage: 1, perPage: response.length }
  }

  const items = Array.isArray(response?.data) ? response.data : []
  const meta = response?.meta && typeof response.meta === 'object' ? response.meta : response ?? {}

  return {
    items,
    total: toNumber(meta.total, items.length),
    page: toNumber(meta.current_page, 1),
    lastPage: Math.max(1, toNumber(meta.last_page, 1)),
    perPage: toNumber(meta.per_page, items.length),
  }
}

export function normalizeCounts(counts = {}) {
  const normalized = Object.fromEntries(RUN_COUNT_KEYS.map(key => [key, toNumber(counts?.[key])]))
  // Counts by review reason, when the server sends them inside `counts`.
  if (counts?.reasons && typeof counts.reasons === 'object') normalized.reasons = counts.reasons
  return normalized
}

/**
 * Questions arrive as plain Hebrew strings (`questions_he`) or as objects with
 * options and a default. Both become objects with a stable id.
 */
export function normalizeQuestions(plan) {
  const source = Array.isArray(plan?.questions) && plan.questions.length
    ? plan.questions
    : (Array.isArray(plan?.questions_he) ? plan.questions_he : [])

  return source.map((question, index) => {
    if (typeof question === 'string') {
      return {
        id: `q${index + 1}`,
        text: question,
        kind: 'text',
        options: [],
        default: null,
        blocking: false,
        answer: null,
      }
    }

    const options = Array.isArray(question?.options)
      ? question.options.map(option => (typeof option === 'string'
        ? { value: option, label: option }
        : { value: option.value, label: option.label_he ?? option.label ?? String(option.value) }))
      : []

    return {
      id: String(question?.id ?? `q${index + 1}`),
      text: question?.text_he ?? question?.text ?? '',
      kind: question?.kind ?? (options.length ? 'choice' : 'text'),
      options,
      default: question?.default ?? null,
      blocking: question?.blocking === true,
      policy: question?.policy ?? question?.topic ?? null,
      answer: question?.answer ?? null,
    }
  })
}

function normalizeVariants(rule) {
  const variants = Array.isArray(rule?.variants) ? rule.variants : []
  return variants.map(variant => ({
    text: variant.text ?? variant.variant ?? '',
    replace: variant.replace ?? variant.replacement ?? '',
    count: toNumber(variant.count ?? variant.occurrences),
    documents: toNumber(variant.documents ?? variant.document_count),
  }))
}

function normalizeAmbiguous(rule) {
  const list = Array.isArray(rule?.ambiguous) ? rule.ambiguous : []
  return list.map((entry, index) => ({
    id: String(entry.id ?? `${rule?.id ?? 'r'}-a${index + 1}`),
    pattern: entry.pattern ?? '',
    proposedReplace: entry.proposed_replace ?? entry.replace ?? '',
    note: straightQuotes(entry.note_he ?? entry.note ?? ''),
    count: toNumber(entry.count),
    documents: toNumber(entry.documents),
  }))
}

function normalizeExceptionCounts(rule) {
  const list = Array.isArray(rule?.exception_counts) ? rule.exception_counts : []
  return Object.fromEntries(list
    .filter(entry => entry?.phrase)
    .map(entry => [entry.phrase, { count: toNumber(entry.count), documents: toNumber(entry.documents) }]))
}

/** `replace_text` pairs; a single `find`/`replace` reads as one pair. */
function normalizePairs(rule) {
  const pairs = Array.isArray(rule?.pairs) ? rule.pairs : (rule?.type === 'replace_text' && rule?.find ? [rule] : [])
  return pairs.map(pair => ({
    find: pair.find ?? '',
    replace: pair.replace ?? '',
    occurrences: toNumber(pair.counts?.occurrences ?? pair.count),
    documents: toNumber(pair.counts?.documents ?? pair.documents),
    variants: normalizeVariants(pair),
  }))
}

/** Where an inserted line goes: the footer, or next to a line of text. */
function normalizePlacement(placement) {
  if (placement && typeof placement === 'object') {
    if (placement.after_text) return { kind: 'after_text', anchor: String(placement.after_text) }
    if (placement.before_text) return { kind: 'before_text', anchor: String(placement.before_text) }
  }
  return { kind: typeof placement === 'string' && placement ? placement : 'footer', anchor: null }
}

export function normalizeRule(rule, index = 0) {
  const counts = rule?.counts && typeof rule.counts === 'object' ? rule.counts : null
  return {
    ...rule,
    id: String(rule?.id ?? `r${index + 1}`),
    type: rule?.type ?? 'unknown',
    enabled: rule?.enabled !== false,
    variants: normalizeVariants(rule),
    ambiguous: normalizeAmbiguous(rule),
    exceptions: Array.isArray(rule?.exceptions) ? rule.exceptions : [],
    exceptionCounts: normalizeExceptionCounts(rule),
    legalContexts: rule?.legal_contexts ?? null,
    documentCount: rule?.documents !== undefined
      ? toNumber(rule.documents)
      : (counts?.documents !== undefined ? toNumber(counts.documents) : null),
    note: rule?.note_he ? straightQuotes(rule.note_he) : null,
    // An Arabic row whose Arabic name the lookup read off the forms (C's 3054e4374): its note says so
    lookedUp: rule?.looked_up === true || rule?.lookedUp === true,
    pairs: normalizePairs(rule),
    morphology: rule?.morphology ?? null,
    wholeWord: rule?.whole_word === true,
    digitsFlexible: rule?.digits_flexible === true,
    scope: rule?.scope === 'line' ? 'line' : 'span',
    sample: rule?.sample && typeof rule.sample === 'object'
      ? { before: rule.sample.before ?? '', after: rule.sample.after ?? '' }
      : null,
    placement: normalizePlacement(rule?.placement),
    // The forms this rule would change, when the plan names them.
    documentIds: Array.isArray(rule?.document_ids) ? rule.document_ids.map(String) : null,
    // A rename's Arabic row (R4): its own wording, beside the Hebrew rule it belongs to.
    language: rule?.language === 'ar' ? 'ar' : 'he',
    ofRule: rule?.of_rule ? String(rule.of_rule) : null,
    // It cannot be turned on: the engine does not write Arabic yet, or its new wording is still empty
    locked: rule?.locked === true,
  }
}

export function normalizePlan(plan) {
  if (!plan || typeof plan !== 'object') return null
  const rules = Array.isArray(plan.rules) ? plan.rules.map(normalizeRule) : []
  return {
    summary: straightQuotes(plan.summary_he ?? plan.summary ?? ''),
    rules,
    questions: normalizeQuestions(plan),
    // Whether the engine writes Arabic yet: until then the Arabic rows are counted, said, and left off.
    arabicWrite: plan.arabic_write === true,
    // The parts of a mixed request the studio cannot do, said plainly, and the
    // forms each concerns when the API names them (lit on the map from the dock).
    unsupported: Array.isArray(plan.unsupported)
      ? plan.unsupported
        .map(part => (typeof part === 'string'
          ? { text: straightQuotes(part), reason: '', alternative: null, documentIds: null }
          : {
              text: straightQuotes(part?.text_he ?? part?.text ?? ''),
              reason: straightQuotes(part?.reason_he ?? part?.reason ?? ''),
              alternative: part?.alternative_he ? straightQuotes(part.alternative_he) : null,
              documentIds: Array.isArray(part?.document_ids) ? part.document_ids.map(String) : null,
            }))
        .filter(part => part.text || part.reason)
      : [],
  }
}

export function normalizeRun(response) {
  const run = unwrap(response, 'run')
  if (!run || typeof run !== 'object') return null

  const scopeCount = toNumber(run.scope?.document_count ?? run.document_count ?? run.counts?.total)

  return {
    ...run,
    id: String(run.id),
    status: run.status ?? 'planning',
    planStatus: run.plan_status ?? null,
    planError: run.plan_error ?? null,
    plan: normalizePlan(run.plan),
    counts: normalizeCounts(run.counts),
    documentCount: scopeCount,
    notifyEmail: run.options?.notify_email === true,
    etaSeconds: run.eta_seconds ?? null,
    planHash: run.plan_hash ?? null,
    // What the server allows next. Absent from older answers, where every
    // action is left to the server to refuse.
    can: run.can && typeof run.can === 'object' ? run.can : null,
    preview: run.preview
      ? { status: run.preview.status ?? 'idle', items: (run.preview.items ?? []).map(normalizeItem).filter(Boolean) }
      : null,
    occurrences: run.occurrences && typeof run.occurrences === 'object'
      ? { status: run.occurrences.status ?? null, summary: run.occurrences.summary ?? null }
      : null,
  }
}

/** Whether the server allows `action` on this run; unknown means "let it say". */
export function runCan(run, action) {
  if (!run?.can || !(action in run.can)) return true
  return run.can[action] === true
}

export function normalizeProgress(response) {
  const progress = unwrap(response, 'progress') ?? {}
  return {
    status: progress.status ?? null,
    counts: normalizeCounts(progress.counts),
    etaSeconds: progress.eta_seconds ?? null,
    startedAt: progress.started_at ?? null,
    finishedAt: progress.finished_at ?? null,
    recent: Array.isArray(progress.recent) ? progress.recent.map(normalizeItem) : [],
  }
}

/** Highlight boxes: fractions of the page image (0–1). Pixel boxes are scaled down. */
export function normalizeBoxes(boxes, width, height) {
  if (!Array.isArray(boxes)) return []
  return boxes
    .map((box) => {
      const raw = Array.isArray(box)
        ? { x: box[0], y: box[1], w: box[2] - box[0], h: box[3] - box[1] }
        : { x: box.x, y: box.y, w: box.w ?? box.width, h: box.h ?? box.height }
      const isPixels = [raw.x, raw.y, raw.w, raw.h].some(value => Number(value) > 1)
      const scaleX = isPixels && width ? width : 1
      const scaleY = isPixels && height ? height : 1
      return {
        x: toNumber(raw.x) / scaleX,
        y: toNumber(raw.y) / scaleY,
        w: toNumber(raw.w) / scaleX,
        h: toNumber(raw.h) / scaleY,
      }
    })
    .filter(box => box.w > 0 && box.h > 0)
}

/**
 * One highlight per changed phrase. For Word documents the engine reports a
 * box per glyph, which draws as a barcode over the very words it marks; boxes
 * on the same line, of the same height and nearly touching are one box.
 * Boxes of different heights (a logo beside a line of text) stay apart.
 * `aspect` is the page's height over its width, to compare gaps in one unit.
 */
export function mergeLineBoxes(boxes, aspect = Math.SQRT2) {
  if (!Array.isArray(boxes) || boxes.length < 2) return Array.isArray(boxes) ? boxes : []
  const sameLine = (a, b) => {
    const low = Math.min(a.h, b.h)
    const high = Math.max(a.h, b.h)
    if (Math.abs(a.y - b.y) > low * 0.25 || high - low > high * 0.35) return false
    const gap = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)
    return gap <= low * aspect * 0.6
  }
  const union = (a, b) => {
    const x = Math.min(a.x, b.x)
    const y = Math.min(a.y, b.y)
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
  }

  let merged = [...boxes].sort((a, b) => (a.y - b.y) || (a.x - b.x))
  let changed = true
  while (changed) {
    changed = false
    const next = []
    merged.forEach((box) => {
      const index = next.findIndex(group => sameLine(group, box))
      if (index === -1) {
        next.push(box)
      } else {
        next[index] = union(next[index], box)
        changed = true
      }
    })
    merged = next
  }
  return merged
}

function imageSource(entry, key) {
  if (entry?.[`${key}_url`]) return entry[`${key}_url`]
  const b64 = entry?.[`${key}_b64`]
  if (!b64) return null
  return b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`
}

export function normalizePages(pages) {
  if (!Array.isArray(pages)) return []
  return pages
    .map((page, index) => {
      const width = toNumber(page.width, 0) || null
      const height = toNumber(page.height, 0) || null
      return {
        page: toNumber(page.page, index + 1),
        before: imageSource(page, 'before'),
        after: imageSource(page, 'after'),
        width,
        height,
        boxes: mergeLineBoxes(normalizeBoxes(page.boxes ?? page.bbox ?? [], width, height), width && height ? height / width : Math.SQRT2),
      }
    })
    .filter(page => page.before || page.after)
}

export function normalizeItem(response) {
  const item = unwrap(response, 'item')
  if (!item || typeof item !== 'object') return null

  // `grade` is what QA said; `qa.grade` can say green about a document the
  // engine left alone, so a document that did not change is shown as such.
  const grade = item.status === 'unchanged'
    ? 'unchanged'
    : (item.grade ?? item.qa?.grade ?? (['green', 'yellow', 'red'].includes(item.status) ? item.status : null))

  return {
    ...item,
    id: String(item.id),
    status: item.status ?? 'pending',
    grade,
    reasons: Array.isArray(item.qa?.reasons_he) ? item.qa.reasons_he : (Array.isArray(item.reasons_he) ? item.reasons_he : []),
    // Informational, never an issue: it can sit on a verified document and
    // changes neither its grade nor the filters.
    notes: (Array.isArray(item.qa?.notes_he) ? item.qa.notes_he : []).filter(note => typeof note === 'string' && note.trim()),
    checks: Array.isArray(item.qa?.checks) ? item.qa.checks : [],
    changes: Array.isArray(item.changes) ? item.changes : [],
    // A document left as it was has nothing to count, whatever was planned for it.
    changeCount: item.status === 'unchanged' ? 0 : toNumber(item.change_count, Array.isArray(item.changes) ? item.changes.length : 0),
    pages: normalizePages(item.pages ?? item.previews ?? []),
    document: item.document ?? (item.document_id ? { id: item.document_id } : null),
    error: item.error ?? null,
    keptForReview: toNumber(item.kept_for_review),
    reasonCodes: Array.isArray(item.qa?.reason_codes) ? item.qa.reason_codes : [],
    /** Whether the server sent reason codes at all, as opposed to an empty list. */
    reasonCodesKnown: Array.isArray(item.qa?.reason_codes),
  }
}

/** `contextClass` stays null until the occurrence has been classified. */
export function normalizeOccurrence(occurrence) {
  return {
    ...occurrence,
    id: String(occurrence.id),
    contextClass: occurrence.context_class ?? null,
    protected: occurrence.protected === true || occurrence.context_class === 'law_citation',
    suggestion: occurrence.suggestion
      ? {
          decision: occurrence.suggestion.decision ?? null,
          replacement: occurrence.suggestion.replacement ?? '',
          confidence: occurrence.suggestion.confidence ?? null,
          reason: occurrence.suggestion.reason_he ?? occurrence.suggestion.reason ?? '',
          needsReview: occurrence.suggestion.needs_review === true,
        }
      : null,
    decision: occurrence.decision ?? null,
  }
}

export function normalizeDocument(response) {
  const doc = unwrap(response, 'document')
  if (!doc || typeof doc !== 'object') return null
  return {
    ...doc,
    id: String(doc.id),
    status: doc.status ?? 'ready',
    health: doc.health ?? {},
    versions: Array.isArray(doc.versions)
      ? [...doc.versions].sort((a, b) => toNumber(b.number) - toNumber(a.number))
      : [],
    // A run's result nobody approved (C's B-P03): no number, never restored, newest first
    proposals: Array.isArray(doc.proposals)
      ? doc.proposals
        .filter(proposal => proposal?.id)
        .map(proposal => ({
          id: String(proposal.id),
          isProposal: true,
          state: proposal.state === 'pending' ? 'pending' : 'not_approved',
          label: proposal.label_he ?? '',
          run: proposal.run?.id ? { id: String(proposal.run.id), instruction: proposal.run.instruction ?? '' } : null,
          thumbnail_url: proposal.thumbnail_url ?? null,
          created_at: proposal.created_at ?? null,
        }))
        .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
      : [],
  }
}

export function normalizeExport(response) {
  const job = unwrap(response, 'export')
  if (!job || typeof job !== 'object') return null
  return {
    ...job,
    id: job.id != null ? String(job.id) : null,
    status: job.status ?? 'queued',
    url: job.url ?? job.file_url ?? null,
    filename: job.file_name ?? job.filename ?? null,
    part: job.part != null ? toNumber(job.part) : null,
    parts: job.parts != null ? toNumber(job.parts) : null,
  }
}

/**
 * Every ZIP an export started: one, or the numbered parts of a library larger
 * than one ZIP holds. An answer without `exports` is a single export.
 */
export function normalizeExports(response) {
  const list = Array.isArray(response?.exports) ? response.exports : null
  if (!list) {
    const single = normalizeExport(response)
    return single ? [single] : []
  }
  return list.map(job => normalizeExport({ export: job })).filter(Boolean)
}

// --- Chat and checks (studio v2) ----------------------------------------------

export const CHAT_KINDS = ['question', 'change', 'clarify', 'unsupported', 'document']

/**
 * Plain text and marked spans of a snippet, for highlighting. Ranges are
 * clamped, ordered and merged, so a bad range never drops text.
 */
export function snippetSegments(snippet) {
  const text = typeof snippet === 'string' ? snippet : String(snippet?.text ?? '')
  const ranges = (Array.isArray(snippet?.highlights) ? snippet.highlights : [])
    .map(range => [Math.max(0, toNumber(range?.[0])), Math.min(text.length, toNumber(range?.[1]))])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])
    .reduce((merged, range) => {
      const last = merged[merged.length - 1]
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1])
      else merged.push([...range])
      return merged
    }, [])

  const segments = []
  let cursor = 0
  ranges.forEach(([start, end]) => {
    if (start > cursor) segments.push({ text: text.slice(cursor, start), mark: false })
    segments.push({ text: text.slice(start, end), mark: true })
    cursor = end
  })
  if (cursor < text.length) segments.push({ text: text.slice(cursor), mark: false })
  return segments
}

/** What the studio is doing while it thinks: "מבינים את הבקשה", "מחפשים ב-569 מסמכים"… */
export function normalizeSteps(steps) {
  if (!Array.isArray(steps)) return []
  return steps
    .map((step, index) => ({
      key: String(step?.key ?? step?.id ?? index),
      label: step?.label_he ?? step?.label ?? '',
      status: ['done', 'active', 'failed'].includes(step?.status) ? step.status : 'pending',
      count: step?.count === null || step?.count === undefined ? null : toNumber(step.count),
      documentIds: Array.isArray(step?.document_ids) ? step.document_ids.map(String) : [],
    }))
    .filter(step => step.label)
}

/** The forms found, each once, by the language they say it in (`{ he, ar, both }`, adding up to the count). */
function normalizeByLanguage(split) {
  if (!split || typeof split !== 'object') return null
  const entries = ['he', 'ar', 'both'].filter(language => split[language] !== undefined && split[language] !== null).map(language => [language, toNumber(split[language])])
  return entries.length ? Object.fromEntries(entries) : null
}

function normalizeAnswerDocument(doc) {
  return {
    id: String(doc?.id ?? ''),
    title: doc?.title ?? doc?.original_filename ?? '',
    formCode: doc?.form_code ?? null,
    versionLabel: doc?.version_label ? String(doc.version_label) : null,
    format: doc?.format ?? null,
    folder: doc?.folder ?? null,
    thumbnailUrl: doc?.thumbnail_url ?? null,
    matchCount: toNumber(doc?.match_count ?? doc?.matches),
    // The languages the question's terms were found in on this form (R4: 'he', 'ar').
    languages: (Array.isArray(doc?.languages) ? doc.languages : []).filter(language => ['he', 'ar'].includes(language)),
    snippets: (Array.isArray(doc?.snippets) ? doc.snippets : [])
      .map(snippet => (typeof snippet === 'string' ? { text: snippet, highlights: [] } : snippet))
      .filter(snippet => snippet?.text),
    // A question about what a form says: the version it read (its pages hold
    // the quotes), whether only its beginning was read, and the form's other
    // copies (another language, an accessible one).
    versionId: doc?.version_id ? String(doc.version_id) : null,
    truncated: doc?.truncated === true,
    otherVersions: (Array.isArray(doc?.other_versions) ? doc.other_versions : [])
      .filter(version => version && version.id !== undefined && version.id !== null)
      .map(version => ({
        id: String(version.id),
        title: version.title ?? '',
        folder: version.folder ?? null,
        language: version.language ?? null,
        format: version.format ?? null,
      })),
  }
}

/**
 * A quote a document answer rests on, checked against its form: its number
 * in the answer (`[n]`), the form, the 1-based page (or null where it could
 * not be placed) and where it sits on the page, as fractions of the page
 * (the API gives PDF points from the top-left corner).
 */
export function normalizeQuote(quote) {
  if (!quote || typeof quote !== 'object') return null
  const n = Number(quote.n)
  if (!Number.isInteger(n) || n < 1) return null
  const page = Number(quote.page)
  const onPage = Number.isInteger(page) && page >= 1 ? page : null
  const width = toNumber(quote.page_width_pt)
  const height = toNumber(quote.page_height_pt)
  const boxes = onPage && width > 0 && height > 0 && Array.isArray(quote.rects)
    ? quote.rects
      .map(rect => (Array.isArray(rect) && rect.length >= 4 ? rect.slice(0, 4).map(Number) : null))
      .filter(rect => rect && rect.every(Number.isFinite))
      .map(([x0, y0, x1, y1]) => {
        const left = Math.min(1, Math.max(0, Math.min(x0, x1) / width))
        const top = Math.min(1, Math.max(0, Math.min(y0, y1) / height))
        const right = Math.min(1, Math.max(0, Math.max(x0, x1) / width))
        const bottom = Math.min(1, Math.max(0, Math.max(y0, y1) / height))
        return { x: left, y: top, w: right - left, h: bottom - top }
      })
      .filter(box => box.w > 0 && box.h > 0)
    : []
  return {
    n,
    documentId: String(quote.document_id ?? ''),
    text: typeof quote.text === 'string' ? quote.text : '',
    page: onPage,
    boxes,
  }
}

export function normalizeCheckSpec(check) {
  if (!check || typeof check !== 'object') return null
  return {
    kind: check.kind ?? null,
    params: check.params && typeof check.params === 'object' ? check.params : {},
    label: check.label_he ?? check.label ?? '',
  }
}

/** One chat message, the person's or the studio's, in the shape the chat draws. */
export function normalizeChatMessage(response) {
  const message = unwrap(response, 'message')
  if (!message || typeof message !== 'object') return null

  const base = {
    id: String(message.id ?? ''),
    role: message.role === 'user' ? 'user' : 'assistant',
    createdAt: message.created_at ?? null,
  }

  if (base.role === 'user') {
    const user = { ...base, kind: 'user', text: message.text ?? message.content ?? message.message ?? '' }
    // As it was asked (POST /chat's scope; null: the whole library). Absent: not known, never the library.
    if (Object.prototype.hasOwnProperty.call(message, 'scope')) user.scope = message.scope ?? null
    return user
  }

  const kind = CHAT_KINDS.includes(message.kind) ? message.kind : 'note'
  const status = ['thinking', 'pending', 'failed'].includes(message.status) ? message.status : 'done'
  const documents = (Array.isArray(message.documents) ? message.documents : []).map(normalizeAnswerDocument).filter(doc => doc.id)
  const documentIds = Array.isArray(message.document_ids) ? message.document_ids.map(String) : documents.map(doc => doc.id)

  return {
    ...base,
    kind,
    status,
    // Why a request was answered as it was (e.g. `create_form`: an import offered, not a change).
    reason: typeof message.reason === 'string' ? message.reason : null,
    steps: normalizeSteps(message.steps),
    error: message.error_he ?? (typeof message.error === 'string' ? message.error : null),
    text: straightQuotes(message.text_he ?? message.text ?? message.message_he ?? message.answer_he ?? ''),
    answer: straightQuotes(message.answer_he ?? message.answer ?? ''),
    count: toNumber(message.count, documentIds.length),
    total: message.total !== undefined ? toNumber(message.total) : null,
    documentIds,
    documents,
    check: normalizeCheckSpec(message.check),
    query: message.query && typeof message.query === 'object' ? message.query : null,
    // Found in Hebrew and in Arabic (R4): the split, and the API's own line for it, when the question asks in both
    byLanguage: normalizeByLanguage(message.by_language),
    languagesText: typeof message.languages_he === 'string' ? message.languages_he.trim() : '',
    interpretation: straightQuotes(message.interpretation_he ?? ''),
    // Wording comparisons: each wording with its forms, and the forms that mix them.
    variants: Array.isArray(message.variants)
      ? message.variants.map(variant => ({
          text: variant?.phrase ?? variant?.text ?? '',
          count: toNumber(variant?.occurrences ?? variant?.count),
          documents: toNumber(variant?.documents),
          documentIds: Array.isArray(variant?.document_ids) ? variant.document_ids.map(String) : [],
        })).filter(variant => variant.text)
      : [],
    mixed: message.docs_with_2plus && typeof message.docs_with_2plus === 'object'
      ? { count: toNumber(message.docs_with_2plus.count), documentIds: Array.isArray(message.docs_with_2plus.document_ids) ? message.docs_with_2plus.document_ids.map(String) : [] }
      : null,
    // An answer by folder: each folder with its forms, to light one at a time.
    groups: (Array.isArray(message.groups) ? message.groups : [])
      .map((group) => {
        const ids = Array.isArray(group?.document_ids) ? group.document_ids.map(String) : []
        return {
          folder: String(group?.folder ?? ''),
          label: group?.label_he ?? group?.label ?? group?.folder ?? '',
          count: toNumber(group?.count, ids.length),
          documentIds: ids,
        }
      })
      .filter(group => group.label && group.documentIds.length),
    assumptions: Array.isArray(message.assumptions_he) ? message.assumptions_he.filter(Boolean).map(straightQuotes) : [],
    run: message.run ? normalizeRun(message.run) : null,
    question: straightQuotes(message.question_he ?? message.question ?? ''),
    suggestions: (Array.isArray(message.suggestions) ? message.suggestions : (Array.isArray(message.options) ? message.options : []))
      .map(suggestion => (typeof suggestion === 'string'
        ? { label: suggestion, message: suggestion, count: null, documentIds: [], patch: null }
        : {
            label: suggestion?.label_he ?? suggestion?.label ?? '',
            message: suggestion?.patch?.message ?? suggestion?.message ?? suggestion?.label_he ?? suggestion?.label ?? '',
            count: suggestion?.count === undefined || suggestion?.count === null ? null : toNumber(suggestion.count),
            documentIds: Array.isArray(suggestion?.document_ids) ? suggestion.document_ids.map(String) : [],
            patch: suggestion?.patch ?? null,
          }))
      .filter(suggestion => suggestion.label),
    forecast: message.forecast && typeof message.forecast === 'object' ? message.forecast : null,
    message: straightQuotes(message.message_he ?? message.message ?? ''),
    parts: (Array.isArray(message.parts) ? message.parts : [])
      .map(part => ({ text: part?.text_he ?? part?.text ?? '', reason: part?.reason_he ?? part?.reason ?? '' }))
      .filter(part => part.text || part.reason),
    alternatives: (Array.isArray(message.alternatives) ? message.alternatives : [])
      .map(alternative => ({
        kind: alternative?.kind ?? 'message',
        label: alternative?.label_he ?? alternative?.label ?? '',
        message: alternative?.message ?? null,
        documentIds: Array.isArray(alternative?.document_ids) ? alternative.document_ids.map(String) : [],
      }))
      .filter(alternative => alternative.label),
    // What a form says: the quotes the answer rests on, how many were taken
    // out because the form does not say them, and what the reading noticed.
    quotes: (Array.isArray(message.quotes) ? message.quotes : [])
      .map(normalizeQuote)
      .filter(quote => quote && quote.text)
      .filter((quote, index, list) => list.findIndex(other => other.n === quote.n) === index)
      // A quote that names no form is the only form's, when there is one.
      .map(quote => (!quote.documentId && documents.length === 1 ? { ...quote, documentId: documents[0].id } : quote)),
    droppedQuotes: toNumber(message.dropped_quotes),
    notes: (Array.isArray(message.notes_he) ? message.notes_he : []).filter(note => typeof note === 'string' && note.trim()).map(straightQuotes),
  }
}

/** A queued chat turn and how far it got. `result` is the studio's message once it settles. */
export function normalizeTurn(response) {
  const turn = unwrap(response, 'turn')
  if (!turn || typeof turn !== 'object' || turn.id === undefined) return null
  const status = ['queued', 'running', 'done', 'failed', 'cancelled'].includes(turn.status) ? turn.status : 'running'
  return {
    id: String(turn.id),
    conversationId: turn.conversation_id ? String(turn.conversation_id) : null,
    status,
    steps: normalizeSteps(turn.steps),
    result: turn.result ? normalizeChatMessage(turn.result) : null,
    error: turn.error_he ?? (typeof turn.error === 'string' ? turn.error : null),
  }
}

export function normalizeConversation(response) {
  const conversation = unwrap(response, 'conversation')
  if (!conversation || typeof conversation !== 'object') return null
  return {
    id: String(conversation.id ?? ''),
    title: conversation.title_he ?? conversation.title ?? '',
    createdAt: conversation.created_at ?? null,
    updatedAt: conversation.updated_at ?? conversation.created_at ?? null,
    lastKind: conversation.last_kind ?? null,
    runIds: Array.isArray(conversation.run_ids) ? conversation.run_ids.map(String) : [],
    messages: (Array.isArray(conversation.messages) ? conversation.messages : []).map(normalizeChatMessage).filter(Boolean),
  }
}

export function normalizeCheck(check) {
  if (!check || typeof check !== 'object') return null
  return {
    id: String(check.id ?? check.key ?? ''),
    label: check.label_he ?? check.label ?? '',
    description: check.description_he ?? check.description ?? '',
    // The person's own question, when the check was saved from an answer.
    question: typeof check.question_he === 'string' && check.question_he.trim() ? straightQuotes(check.question_he.trim()) : null,
    kind: check.kind ?? null,
    params: check.params && typeof check.params === 'object' ? check.params : {},
    count: check.count === null || check.count === undefined ? null : toNumber(check.count),
    total: check.total === null || check.total === undefined ? null : toNumber(check.total),
    isDefault: check.default === true,
    removable: check.removable !== false,
  }
}

export function normalizeChecks(response) {
  const list = Array.isArray(response) ? response : (Array.isArray(response?.checks) ? response.checks : (Array.isArray(response?.data) ? response.data : []))
  return {
    status: response?.status ?? 'ready',
    checks: list.map(normalizeCheck).filter(check => check?.id),
  }
}
