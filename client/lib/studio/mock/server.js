import {
  OLD_NAME_VARIANTS,
  cleanHealth,
  createFixtureDocuments,
  foldersFor,
  hashString,
  libraryStats,
  mulberry32,
  randomUploadHealth,
  serializeDocument,
  thumbnailFor,
} from './fixtures.js'
import { pageBoxes, pageSvg } from './pages.js'
import { routeTemplates, seedTemplates } from './templates.js'

const workspaces = new Map()
const PLAN_DELAY_MS = 2800
const PREVIEW_DELAY_MS = 2000
const RUN_RATE_PER_SECOND = 7
const DEFAULT_COUNTS = {
  total: 0, done: 0, green: 0, yellow: 0, red: 0, unchanged: 0, approved: 0, rejected: 0, rolled_back: 0, skipped: 0, awaiting_review: 0,
}

function nowIso() {
  return new Date().toISOString()
}

function makeError(status, message) {
  return Object.assign(new Error(message), {
    status,
    statusCode: status,
    data: { message },
  })
}

function notFound(message = 'לא מצאנו את הפריט המבוקש') {
  throw makeError(404, message)
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function pseudoLatency(method, path) {
  // A new form takes the engine 20 to 30 seconds; a few here, so its wait is seen.
  if (method === 'POST' && /\/generate$/.test(path)) return 3500
  // The API writes the list's sheet before it answers; here too, so its wait is seen.
  if (method === 'POST' && /\/exports\/list$/.test(path)) return 1500
  if (method === 'GET') return 200 + (hashString(`${method}:${path}:${Date.now()}`) % 251)
  return 350 + (hashString(`${method}:${path}:${Date.now()}`) % 351)
}

function dataUrl(text, type = 'text/plain') {
  return `data:${type};charset=utf-8,${encodeURIComponent(text)}`
}

function uid(prefix, seed = '') {
  const part = hashString(`${prefix}:${seed}:${Date.now()}:${uid.counter}`).toString(36)
  uid.counter += 1
  return `${prefix}-${part}`
}
uid.counter = 1

function safeLocalStorageFail(path) {
  try {
    const value = globalThis.localStorage?.getItem('formy:studio-mock-fail')
    return typeof value === 'string' && value.length > 0 && path.includes(value)
  } catch {
    return false
  }
}

// `formy:studio-mock-legal-question` = '1' asks the legal question again, as a
// workspace with the API's `studio:legal-question --on` does; by default a
// rename includes legal texts and nothing is asked.
function mockLegalQuestion() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-legal-question') === '1'
  } catch {
    return false
  }
}

// `formy:studio-mock-empty` = '1' in this browser's storage starts every
// workspace with an empty library: the first screen a new organisation meets.
function mockEmptyLibrary() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-empty') === '1'
  } catch {
    return false
  }
}

function parsePath(path) {
  const parts = String(path).split('/').filter(Boolean).map(part => decodeURIComponent(part))
  if (parts[0] !== 'studio' || !parts[1]) notFound('נתיב הסטודיו לא קיים')
  return { workspaceId: parts[1], parts: parts.slice(2) }
}

function pageMeta(page, perPage, total) {
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  return { current_page: page, last_page: lastPage, per_page: perPage, total }
}

function paginate(items, query = {}, defaultPerPage = 25) {
  const page = Math.max(1, Number(query.page) || 1)
  const perPage = Math.max(1, Math.min(100, Number(query.per_page) || defaultPerPage))
  const offset = (page - 1) * perPage
  return {
    data: items.slice(offset, offset + perPage),
    meta: pageMeta(page, perPage, items.length),
  }
}

function ensureWorkspace(workspaceId) {
  if (!workspaces.has(workspaceId)) {
    const state = {
      workspaceId,
      documents: mockEmptyLibrary() ? [] : createFixtureDocuments(workspaceId),
      runs: [],
      exports: new Map(),
      generated: new Map(),
      versions: new Map(),
      itemById: new Map(),
      conversations: [],
      // The studio watches nothing it was not asked to: no checks until one is saved.
      checks: [],
    }
    if (state.documents.length) {
      seedVersions(state)
      seedRuns(state)
    }
    workspaces.set(workspaceId, state)
  }
  const state = workspaces.get(workspaceId)
  refreshState(state)
  return state
}

function seedVersions(state) {
  state.documents.forEach((doc) => {
    state.versions.set(doc.id, [{
      id: doc.current_version.id,
      number: 1,
      created_at: doc.current_version.created_at,
      created_by: { name: 'דנה כהן' },
      run: null,
      size: 120000 + (hashString(doc.id) % 900000),
      format: doc.format,
      page_count: doc.page_count,
      sha256: hashString(`${doc.id}:v1`).toString(16).padStart(64, '0'),
      is_current: true,
      thumbnail_url: thumbnailFor(doc),
    }])
  })
}

function seedRuns(state) {
  const completedAt = new Date(Date.now() - (3 * 24 * 60 * 60 * 1000)).toISOString()
  const rolledAt = new Date(Date.now() - (9 * 24 * 60 * 60 * 1000)).toISOString()
  state.runs.push({
    id: `run-${state.workspaceId}-history-1`,
    instruction: 'החליפו את הלוגו בטפסים של אגף הגבייה',
    status: 'completed',
    plan_status: 'ready',
    plan_error: null,
    plan: buildPlan(state, 'החליפו לוגו', state.documents.slice(0, 42)),
    scope: { document_count: 42 },
    options: { notify_email: true },
    counts: { ...DEFAULT_COUNTS, total: 42, done: 42, green: 40, yellow: 2, approved: 40, awaiting_review: 2 },
    eta_seconds: 0,
    created_by: { name: 'דנה כהן' },
    created_at: new Date(Date.now() - (4 * 24 * 60 * 60 * 1000)).toISOString(),
    started_at: new Date(Date.now() - (3 * 24 * 60 * 60 * 1000) - 900000).toISOString(),
    finished_at: completedAt,
    rolled_back_at: null,
    _scopeIds: state.documents.slice(0, 42).map(doc => doc.id),
    _items: [],
  })
  state.runs.push({
    id: `run-${state.workspaceId}-history-2`,
    instruction: 'עדכנו את שם הארגון בטפסי השירות',
    status: 'rolled_back',
    plan_status: 'ready',
    plan_error: null,
    plan: buildPlan(state, 'שנו את שם הארגון', state.documents.slice(60, 90)),
    scope: { document_count: 30 },
    options: { notify_email: false },
    counts: { ...DEFAULT_COUNTS, total: 30, done: 30, green: 28, yellow: 1, red: 1, rolled_back: 29 },
    eta_seconds: 0,
    created_by: { name: 'דנה כהן' },
    created_at: new Date(Date.now() - (10 * 24 * 60 * 60 * 1000)).toISOString(),
    started_at: new Date(Date.now() - (9 * 24 * 60 * 60 * 1000) - 800000).toISOString(),
    finished_at: rolledAt,
    rolled_back_at: rolledAt,
    _scopeIds: state.documents.slice(60, 90).map(doc => doc.id),
    _items: [],
  })
  state.runs.forEach(run => seedHistoryItems(state, run))
}

/**
 * A past request's forms, as the API keeps them: each with its grade, the
 * verified ones approved (or, for an undone request, every changed one undone),
 * and the request's counts read from them, so its page, its lens on the map
 * and the history agree.
 */
function seedHistoryItems(state, run) {
  run._items = docsByIds(state, run._scopeIds).map((doc, index) => {
    const item = makeRunItem(run, doc, index, true)
    if (run.status === 'rolled_back') {
      if (['green', 'yellow'].includes(item.status)) item.status = 'rolled_back'
    } else if (item.status === 'green') {
      item.status = 'approved'
    }
    item.updated_at = run.finished_at
    state.itemById.set(item.id, item)
    return item
  })
  recalcCounts(run)
}

function refreshState(state) {
  refreshUploadedDocuments(state)
  state.runs.forEach(run => refreshRun(state, run))
}

function refreshUploadedDocuments(state) {
  const now = Date.now()
  state.documents.forEach((doc) => {
    if (doc.status === 'inspecting' && doc._readyAt && now >= doc._readyAt) {
      const details = randomUploadHealth(doc.id, doc.format)
      doc.status = 'ready'
      doc.tagged = details.tagged
      doc.health = details.health
      doc.updated_at = nowIso()
      delete doc._readyAt
    }
  })
}

function refreshRun(state, run) {
  if (run.status === 'planning' && Date.now() - run._createdAt >= PLAN_DELAY_MS) {
    if (run.instruction.includes('נכשל')) {
      run.status = 'failed'
      run.plan_status = 'failed'
      run.plan_error = 'לא הצלחנו להכין מתווה לבקשה. נסו לנסח אותה מחדש.'
      return
    }
    run.status = 'planned'
    run.plan_status = 'ready'
    run.plan = buildPlan(state, run.instruction, docsByIds(state, run._scopeIds))
  }

  if (run.status === 'running') refreshRunningRun(state, run)
}

function refreshRunningRun(state, run) {
  if (run._retry) {
    refreshRetry(run)
    return
  }
  const elapsed = Math.max(0, (Date.now() - run._startedAt) / 1000)
  const done = Math.min(run.counts.total, Math.floor(elapsed * RUN_RATE_PER_SECOND))
  if (done <= run.counts.done) return

  const docs = docsByIds(state, run._scopeIds)
  for (let index = run.counts.done; index < done; index += 1) {
    const doc = docs[index]
    if (!doc) continue
    const item = makeRunItem(run, doc, index, true)
    run._items[index] = item
    state.itemById.set(item.id, item)
  }
  recalcCounts(run)

  if (run.counts.done >= run.counts.total) {
    run.status = run.counts.red > 0 || run.counts.yellow > 0 ? 'completed_with_issues' : 'completed'
    run.finished_at = nowIso()
    run.eta_seconds = 0
    createVersionsForRun(state, run)
  } else {
    run.eta_seconds = Math.ceil((run.counts.total - run.counts.done) / RUN_RATE_PER_SECOND)
  }
}

function createVersionsForRun(state, run) {
  if (run._versionsCreated) return
  run._versionsCreated = true
  run._items.forEach((item) => {
    if (!['green', 'yellow', 'approved'].includes(item.status)) return
    const doc = state.documents.find(entry => entry.id === item.document.id)
    if (!doc) return
    const versions = state.versions.get(doc.id) ?? []
    versions.forEach(version => { version.is_current = false })
    const version = {
      id: `ver-${doc.id}-${versions.length + 1}`,
      number: versions.length + 1,
      created_at: item.updated_at,
      created_by: { name: 'דנה כהן' },
      run: { id: run.id, instruction: run.instruction },
      size: 130000 + (hashString(`${doc.id}:${run.id}`) % 900000),
      format: doc.format,
      page_count: doc.page_count,
      sha256: hashString(`${doc.id}:${run.id}`).toString(16).padStart(64, '0'),
      is_current: true,
      thumbnail_url: pageSvg({ title: doc.title, code: doc.form_code, version: doc.version_label, oldName: false, oldLogo: false, whatsapp: true, seed: versionSeed(doc, run), lang: doc.language }),
    }
    versions.unshift(version)
    state.versions.set(doc.id, versions)
    doc.current_version = { id: version.id, number: version.number, created_at: version.created_at }
    // What the form says changes when its result is approved, as the API's does (see takeApproval).
    doc.thumbnail_url = version.thumbnail_url
    doc.updated_at = version.created_at
  })
}

function versionSeed(doc, run) {
  return `${doc.id}:${run.id}`
}

// The API's buckets split the documents to check, one each
// (StudioReasonCodes::bucket): a file problem first (any code outside the
// policy and info ones), then a legal decision, and anything else, a
// document with no code included, is for a person to review.
const NOT_TECHNICAL = ['legal_review', 'review_needed', 'font_fallback_new_line', 'faux_bold', 'scanned_pages', 'repaired_file', 'restrictions_dropped']
const REASON_BUCKET_ALIASES = { legal: 'legal_review', review_needed: 'review' }

function reasonBucketOf(item) {
  const codes = item.qa?.reason_codes ?? []
  if (codes.some(code => !NOT_TECHNICAL.includes(code))) return 'technical'
  if (codes.includes('legal_review')) return 'legal_review'
  return 'review'
}

function inReasonBucket(item, bucket) {
  return item.grade === 'yellow' && reasonBucketOf(item) === (REASON_BUCKET_ALIASES[bucket] ?? bucket)
}

function recalcCounts(run) {
  const counts = { ...DEFAULT_COUNTS, total: run.counts.total }
  run._items.filter(Boolean).forEach((item) => {
    // As the API counts: grades by `grade`, everything else by `status`.
    if (!['pending', 'processing'].includes(item.status)) counts.done += 1
    if (['green', 'yellow', 'red'].includes(item.grade)) counts[item.grade] += 1
    if (['unchanged', 'approved', 'rejected', 'rolled_back', 'skipped'].includes(item.status)) counts[item.status] += 1
    if (['green', 'yellow'].includes(item.status)) counts.awaiting_review += 1
  })
  const items = run._items.filter(Boolean)
  counts.reasons = {
    legal_review: items.filter(item => inReasonBucket(item, 'legal_review')).length,
    technical: items.filter(item => inReasonBucket(item, 'technical')).length,
    review: items.filter(item => inReasonBucket(item, 'review')).length,
  }
  run.counts = counts
}

function publicRun(run) {
  return {
    id: run.id,
    instruction: run.instruction,
    status: run.status,
    plan_status: run.plan_status,
    plan_error: run.plan_error,
    plan: run.plan,
    scope: run.scope,
    options: run.options,
    counts: run.counts,
    eta_seconds: run.eta_seconds,
    preview: run.preview,
    created_by: run.created_by,
    created_at: run.created_at,
    started_at: run.started_at,
    finished_at: run.finished_at,
    rolled_back_at: run.rolled_back_at,
    ...mockForecast(run),
  }
}

/** The engine's dry run on a sample, as the API reports it once a plan is ready. */
function mockForecast(run) {
  if (run.plan_status !== 'ready' || !run.plan) return { forecast: null, forecast_status: run.plan_status === 'compiling' ? 'running' : null }
  const documents = Number(run.scope?.document_count) || 0
  const sample = Math.min(30, documents)
  const yellow = Math.round(sample * 0.1)
  const red = sample >= 20 ? 1 : 0
  return {
    forecast: { sample, documents, exact: sample === documents, green: Math.max(0, sample - yellow - red), yellow, red, unchanged: 0, error: 0, reasons: { no_room: yellow } },
    forecast_status: 'ready',
  }
}

function docsByIds(state, ids) {
  const idSet = new Set(ids ?? [])
  return state.documents.filter(doc => idSet.has(doc.id))
}

function matchesHealth(doc, key) {
  if (key === 'old_name') return (doc.health?.old_name?.total ?? 0) > 0
  if (key === 'old_logo') return doc.health?.old_logo === true
  if (key === 'fax_no_whatsapp') return doc.health?.fax === true && doc.health?.whatsapp !== true
  if (key === 'untagged') return doc.format === 'pdf' && doc.tagged === false
  if (key === 'outdated_year') return doc.health?.outdated_year === true
  return true
}

function applyDocumentFilter(documents, query = {}) {
  const search = String(query.search ?? '').trim().toLowerCase()
  return documents.filter((doc) => {
    if (search) {
      const haystack = `${doc.title} ${doc.form_code} ${doc.original_filename}`.toLowerCase()
      if (!haystack.includes(search)) return false
    }
    if (query.format && doc.format !== query.format) return false
    if (query.language && doc.language !== query.language) return false
    if (query.folder && doc.folder !== query.folder) return false
    if (query.health && !matchesHealth(doc, query.health)) return false
    if (query.check && !matchesCheck(doc, checkById(query._state, query.check))) return false
    return true
  })
}

function sortDocuments(documents, sort = '-updated_at') {
  const sorted = [...documents]
  if (sort === 'title') return sorted.sort((a, b) => a.title.localeCompare(b.title, 'he'))
  if (sort === 'form_code') return sorted.sort((a, b) => a.form_code.localeCompare(b.form_code, 'he', { numeric: true }))
  return sorted.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
}

function documentGrade(state, doc) {
  for (const run of state.runs) {
    const item = run._items?.find?.(entry => entry?.document?.id === doc.id)
    if (item) return item.grade ?? null
  }
  return null
}

function documentIndex(state) {
  const bits = Object.fromEntries(state.checks.map((check, index) => [check.id, 1 << index]))
  return {
    total: state.documents.length,
    check_bits: bits,
    documents: state.documents.map(doc => ({
      id: doc.id,
      title: doc.title,
      form_code: doc.form_code,
      version_label: doc.version_label ?? null,
      folder: doc.folder,
      format: doc.format,
      page_count: doc.page_count,
      status: doc.status,
      thumbnail_url: thumbnailFor(doc),
      checks: state.checks.reduce((mask, check) => (matchesCheck(doc, check) ? mask | bits[check.id] : mask), 0),
      grade: documentGrade(state, doc),
    })),
  }
}

function listDocuments(state, query = {}) {
  if (query.view === 'index') return documentIndex(state)
  const filtered = sortDocuments(applyDocumentFilter(state.documents, { ...query, _state: state }), query.sort)
  const page = paginate(filtered.map(doc => serializeDocument(doc)), query, 50)
  return {
    ...page,
    stats: libraryStats(state.documents),
    folders: foldersFor(state.documents),
  }
}

function documentOrFail(state, id) {
  const doc = state.documents.find(entry => entry.id === id)
  if (!doc) notFound()
  return doc
}

function getDocument(state, id) {
  const doc = documentOrFail(state, id)
  const versions = state.versions.get(id) ?? []
  return { document: { ...serializeDocument(doc), versions: versions.map(version => ({ ...version })) } }
}

function getPages(state, documentId, versionId) {
  const doc = documentOrFail(state, documentId)
  const versions = state.versions.get(documentId) ?? []
  const version = versions.find(entry => entry.id === versionId)
  if (!version) notFound('הגרסה לא נמצאה.')
  const isOriginal = version.number === 1
  const pages = Array.from({ length: doc.page_count }, (_, index) => ({
    page: index + 1,
    url: pageSvg({
      title: doc.title,
      code: doc.form_code,
      version: doc.version_label,
      oldName: isOriginal && (doc.health?.old_name?.total ?? 0) > 0,
      oldLogo: isOriginal && doc.health?.old_logo === true,
      whatsapp: !isOriginal || doc.health?.whatsapp === true,
      page: index + 1,
      pages: doc.page_count,
      seed: `${doc.id}:${version.id}:${index}`,
      lang: doc.language,
    }),
    width: 595,
    height: 842,
  }))
  return { pages }
}

function rollbackDocument(state, id, body = {}) {
  const doc = documentOrFail(state, id)
  const versions = state.versions.get(id) ?? []
  const version = versions.find(entry => entry.id === body.version_id)
  if (!version) notFound('הגרסה לא נמצאה.')
  versions.forEach(entry => { entry.is_current = entry.id === version.id })
  doc.current_version = { id: version.id, number: version.number, created_at: version.created_at }
  doc.updated_at = nowIso()
  doc.thumbnail_url = version.thumbnail_url
  return { document: serializeDocument(doc) }
}

function removeDocument(state, id) {
  const index = state.documents.findIndex(doc => doc.id === id)
  if (index === -1) notFound()
  state.documents.splice(index, 1)
  state.versions.delete(id)
  return { ok: true }
}

function fileEntriesFromBody(body) {
  if (!body) return []
  if (typeof body.getAll === 'function') {
    const files = body.getAll('files[]')
    const paths = body.getAll('paths[]')
    return files.map((file, index) => ({ file, path: paths[index] ?? '' }))
  }
  if (Array.isArray(body.files)) {
    return body.files.map((file, index) => ({ file, path: body.paths?.[index] ?? '' }))
  }
  return []
}

function uploadDocuments(state, body) {
  const accepted = []
  const rejected = []
  const entries = fileEntriesFromBody(body).slice(0, 20)
  entries.forEach(({ file, path }, index) => {
    const filename = file?.name ?? `document-${index + 1}.pdf`
    if (filename.toLowerCase().includes('bad')) {
      rejected.push({ index, filename, message: 'לא הצלחנו לקרוא את הקובץ. ייתכן שהוא פגום או מוגן בסיסמה.' })
      return
    }
    const format = filename.split('.').pop()?.toLowerCase() ?? 'pdf'
    const cleanFormat = ['pdf', 'docx', 'doc'].includes(format) ? format : 'pdf'
    const title = filename.replace(/\.[^.]+$/, '').replaceAll(/[-_]+/g, ' ').trim() || 'מסמך חדש'
    const id = uid('doc', `${state.workspaceId}:${filename}`)
    const versionId = `ver-${id}-1`
    const codeMatch = filename.match(/(\d{2,5})/)
    const doc = {
      id,
      title,
      original_filename: filename,
      folder: path || 'העלאות',
      format: cleanFormat,
      language: 'he',
      form_code: codeMatch?.[1] ?? String(9000 + accepted.length),
      version_label: '10.2026',
      page_count: 1 + (hashString(filename) % 4),
      page_size: 'A4',
      producer: 'Microsoft® Word 2016',
      tagged: cleanFormat === 'pdf' ? null : null,
      status: 'inspecting',
      error: null,
      health: cleanHealth(),
      thumbnail_url: null,
      current_version: { id: versionId, number: 1, created_at: nowIso() },
      paired_document_id: null,
      updated_at: nowIso(),
      created_at: nowIso(),
      _readyAt: Date.now() + 3000 + (hashString(id) % 3001),
    }
    state.documents.unshift(doc)
    state.versions.set(doc.id, [{
      id: versionId,
      number: 1,
      created_at: doc.created_at,
      created_by: { name: 'דנה כהן' },
      run: null,
      size: file?.size ?? 128000,
      format: doc.format,
      page_count: doc.page_count,
      sha256: hashString(`${doc.id}:upload`).toString(16).padStart(64, '0'),
      is_current: true,
      thumbnail_url: thumbnailFor(doc),
    }])
    accepted.push({ index, document: serializeDocument(doc) })
  })
  return { accepted, rejected }
}

function variantTotals(docs) {
  const totals = new Map()
  docs.forEach((doc) => {
    const variants = doc.health?.old_name?.variants ?? {}
    Object.entries(variants).forEach(([text, count]) => {
      if (!totals.has(text)) totals.set(text, { count: 0, documents: 0 })
      const entry = totals.get(text)
      entry.count += Number(count) || 0
      entry.documents += 1
    })
  })
  return totals
}

function buildRenameRule(docs) {
  const totals = variantTotals(docs)
  const variants = Object.entries(OLD_NAME_VARIANTS).map(([text, replace]) => {
    const entry = totals.get(text) ?? { count: 0, documents: 0 }
    return { text, replace, count: entry.count, documents: entry.documents }
  }).filter(variant => variant.count > 0)
  const ambiguousCount = variants.filter(variant => ['המוסד', 'למוסד'].includes(variant.text)).reduce((sum, variant) => sum + variant.count, 0)
  // The forms the rename reaches: any full name form, as the API lists them beside the count.
  const renamed = docs.filter(doc => Object.entries(doc.health?.old_name?.variants ?? {})
    .some(([text, count]) => !['המוסד', 'למוסד'].includes(text) && Number(count) > 0))
  const occurrences = variants.filter(variant => !['המוסד', 'למוסד'].includes(variant.text)).reduce((sum, variant) => sum + variant.count, 0)
  return {
    id: 'r1',
    type: 'rename_entity',
    summary_he: 'החלפת "המוסד לביטוח לאומי" ב"הביטוח הלאומי" בכל הצורות הדקדוקיות',
    find: 'המוסד לביטוח לאומי',
    replace: 'הביטוח הלאומי',
    morphology: 'he_definite_np',
    exceptions: ['חוק הביטוח הלאומי', 'דמי ביטוח לאומי'],
    legal_contexts: mockLegalQuestion() ? 'review' : 'replace',
    variants,
    ambiguous: [{
      id: 'ambiguous-old-name',
      pattern: 'המוסד',
      proposed_replace: 'הביטוח הלאומי',
      note_he: 'הנוסח מופיע בלי ה\' הידיעה – יש להכריע לפי ההקשר',
      count: ambiguousCount,
      documents: docs.filter(doc => (doc.health?.old_name?.variants?.['המוסד'] ?? 0) > 0).length,
    }],
    counts: { occurrences, documents: renamed.length },
    document_ids: renamed.map(doc => doc.id),
    enabled: true,
  }
}

function buildPlan(state, instruction, docs) {
  const text = instruction || ''
  const rules = []
  const wantsRename = /שם|מוסד|ארגון/.test(text)
  const wantsLogo = /לוגו|סמל/.test(text)
  const wantsWhatsapp = /וואטסאפ|whatsapp/i.test(text)
  const wantsVersion = /תאריך|גרסה/.test(text)
  const numberChange = text.match(/החליפו את (?:מספר )?(?:ה)?(?:פקס |טלפון )?\u200E?([\d*()\- ]{5,}?)\s+(?:במספר|ב-?)\s*\u200E?([\d*()\- ]{3,})/)
  const wantsSendingFax = /(הסירו|מחקו)[^.]*בפקס[^.]*הוראות המשלוח/.test(text)
  const wantsDeleteFax = !wantsSendingFax && /(הסירו|מחקו)[^.]*פקס/.test(text)
  const unsupported = unsupportedParts(text)

  // Each non-rename rule says how many documents it reaches, and which, as the API does.
  const logoDocs = docs.filter(doc => doc.health?.old_logo)
  const whatsappDocs = docs.filter(doc => !doc.health?.whatsapp)
  const idsOf = list => list.map(doc => doc.id)
  const logoRule = { id: 'r2', type: 'replace_logo', summary_he: 'החלפת הלוגו', asset: 'studio_asset:new_logo', match: 'header_logo', enabled: true, documents: logoDocs.length, document_ids: idsOf(logoDocs) }

  const faxDocuments = docs.filter(doc => doc.health?.fax === true)
  const callDocuments = docs.filter((doc, index) => index % 4 === 1)
  if (wantsSendingFax) {
    const occurrences = faxDocuments.length
    rules.push({
      id: 'r7',
      type: 'replace_text',
      enabled: true,
      summary_he: 'החלפת "בדואר, בפקס או" ב"בדואר או"',
      morphology: 'none',
      whole_word: true,
      digits_flexible: false,
      counts: { occurrences, documents: faxDocuments.length },
      document_ids: idsOf(faxDocuments),
      pairs: [{
        find: 'בדואר, בפקס או',
        replace: 'בדואר או',
        counts: { occurrences, documents: faxDocuments.length },
        document_ids: idsOf(faxDocuments),
        variants: [
          { text: 'בדואר, בפקס או', replacement: 'בדואר או', occurrences: Math.round(occurrences * 0.8), documents: Math.round(faxDocuments.length * 0.8) },
          { text: 'בדואר ,בפקס או', replacement: 'בדואר או', occurrences: Math.round(occurrences * 0.2), documents: Math.round(faxDocuments.length * 0.2) },
        ],
      }],
      exceptions: [],
      ambiguous: [],
    })
    // Like the API: every other sentence the item is in is reported, with its forms, never edited.
    const otherSentence = docs.filter((doc, index) => index % 80 === 3).slice(0, 7)
    if (otherSentence.length) {
      unsupported.push({
        // As the API words it (trans_choice): one form is said as one.
        text_he: otherSentence.length === 1
          ? 'בעוד טופס אחד "בפקס" מופיע במשפט אחר (לדוגמה: "ניתן לשלוח את הטופס בפקס למספר 02-6709000"). לא שינינו אותו אוטומטית.'
          : `בעוד ${otherSentence.length} טפסים "בפקס" מופיע במשפט אחר (לדוגמה: "ניתן לשלוח את הטופס בפקס למספר 02-6709000"). לא נשנה אותם אוטומטית.`,
        reason_he: '',
        document_ids: idsOf(otherSentence),
      })
    }
  }
  if (numberChange) {
    const [, find, replace] = numberChange
    const occurrences = callDocuments.length + Math.round(callDocuments.length * 0.1)
    rules.push({
      id: 'r5',
      type: 'replace_text',
      enabled: true,
      summary_he: `להחליף את "${find.trim()}" ב"${replace.trim()}"`,
      morphology: 'none',
      whole_word: true,
      digits_flexible: true,
      counts: { occurrences, documents: callDocuments.length },
      document_ids: idsOf(callDocuments),
      pairs: [{
        find: find.trim(),
        replace: replace.trim(),
        counts: { occurrences, documents: callDocuments.length },
        document_ids: idsOf(callDocuments),
        variants: [
          { text: find.trim(), replacement: replace.trim(), occurrences: Math.round(occurrences * 0.7), documents: Math.round(callDocuments.length * 0.7) },
          { text: find.trim().replace('-', ' '), replacement: replace.trim(), occurrences: Math.round(occurrences * 0.2), documents: Math.round(callDocuments.length * 0.2) },
          { text: `(${find.trim().split('-')[0]}) ${find.trim().split('-')[1] ?? ''}`.trim(), replacement: replace.trim(), occurrences: Math.max(1, Math.round(occurrences * 0.1)), documents: Math.max(1, Math.round(callDocuments.length * 0.1)) },
        ],
      }],
      exceptions: [],
      ambiguous: [],
    })
  }
  if (wantsDeleteFax) {
    rules.push({
      id: 'r6',
      type: 'delete_text',
      enabled: true,
      summary_he: 'למחוק את השורות שבהן מופיע "פקס"',
      find: 'פקס',
      scope: 'line',
      counts: { occurrences: faxDocuments.length, documents: faxDocuments.length },
      document_ids: idsOf(faxDocuments),
      sample: { before: 'טלפון: 02-6709211 | פקס: 02-6709000', after: 'טלפון: 02-6709211' },
    })
  }
  if (wantsRename) rules.push(buildRenameRule(docs), ...arabicRenameRule(docs))
  if (wantsLogo) rules.push(logoRule)
  if (wantsWhatsapp) rules.push({ id: 'r3', type: 'insert_line', summary_he: 'הוספת השורה "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"', text: 'ניתן לפנות אלינו גם בוואטסאפ: 050-0000000', placement: 'above_footer_code', style: 'match_neighbor', enabled: true, documents: whatsappDocs.length, document_ids: idsOf(whatsappDocs) })
  if (wantsVersion) rules.push({ id: 'r4', type: 'bump_version_label', summary_he: 'עדכון תאריך הגרסה ל־10.2026', value: '10.2026', only_if_changed: true, enabled: true, documents: docs.length, document_ids: idsOf(docs) })
  if (!rules.length && !unsupported.length) {
    rules.push(buildRenameRule(docs), ...arabicRenameRule(docs))
    rules.push(logoRule)
  }

  const questions = []
  const renameRule = rules.find(rule => rule.id === 'r1')
  if (renameRule && mockLegalQuestion()) {
    questions.push({
      id: 'legal_name',
      policy: 'legal_contexts',
      kind: 'choice',
      text_he: `מה לעשות כשהשם "${renameRule.find}" מופיע בטקסט משפטי (ויתור סודיות, הוראות לבנק, הסכמות)?`,
      options: [
        { value: 'review', label_he: 'לסמן לבדיקה' },
        { value: 'keep', label_he: 'להשאיר את השם המשפטי' },
        { value: 'replace', label_he: 'להחליף גם בטקסטים המשפטיים' },
      ],
      default: 'review',
      blocking: true,
      answer: null,
    })
  }
  if (rules.some(rule => rule.id === 'r3')) {
    questions.push({ id: 'whatsapp_number', kind: 'text', text_he: 'לאיזה מספר וואטסאפ להפנות?', default: '050-0000000', blocking: false, answer: null })
  }
  if (rules.some(rule => rule.id === 'r4')) {
    questions.push({
      id: 'version_style',
      kind: 'choice',
      text_he: 'איך לכתוב את תאריך הגרסה?',
      options: [
        { value: 'month_name', label_he: 'אוקטובר 2026' },
        { value: 'numeric', label_he: '10.2026' },
      ],
      default: 'numeric',
      blocking: false,
      answer: null,
    })
  }

  return {
    summary_he: summaryForRules(rules),
    rules,
    questions,
    unsupported,
    arabic_write: mockArabicWrite(),
  }
}

/**
 * The Hebrew rename's Arabic row (C's 1b): its own find and the model's
 * replacement, counted; off and said so until the engine writes Arabic.
 */
function arabicRenameRule(docs) {
  const arabicDocs = docs.filter(doc => matchesArabic(doc, 'مؤسسة التأمين الوطني'))
  if (!arabicDocs.length) return []
  const occurrences = arabicDocs.reduce((sum, doc) => sum + 1 + (docHash(doc) % 3), 0)
  const rule = {
    id: 'r1-ar',
    type: 'rename_entity',
    language: 'ar',
    find: 'مؤسسة التأمين الوطني',
    // `formy:studio-mock-arabic-empty` = '1': the model proposed no Arabic wording
    replace: mockArabicEmpty() ? '' : 'التأمين الوطني',
    counts: { occurrences, documents: arabicDocs.length },
    document_ids: arabicDocs.map(doc => doc.id),
    of_rule: 'r1',
    morphology: 'ar_proclitics',
    proposed: true,
    // `formy:studio-mock-arabic-lookup` = '1': its Arabic name read off the forms by the lookup (C's 3054e4374)
    ...(mockArabicLookup() ? { looked_up: true } : {}),
  }
  // Each spelling with its proclitics, as C counts them (and the replacement each takes)
  const prefixed = Math.round(occurrences * 0.35)
  rule.variants = [
    { text: 'مؤسسة التأمين الوطني', count: occurrences - prefixed, documents: arabicDocs.length, prefix: '' },
    { text: 'لمؤسسة التأمين الوطني', count: prefixed, documents: Math.max(1, Math.round(arabicDocs.length * 0.4)), prefix: 'ل' },
  ]
  arabicVariants(rule)
  arabicRowState(rule, true)
  return [rule]
}

/** A variant's replacement follows the row's: «ل» joins the new wording's article («للتأمين»). */
function arabicVariants(rule) {
  const replace = String(rule.replace ?? '').trim()
  for (const variant of rule.variants ?? []) {
    variant.replace = !replace ? '' : variant.prefix === 'ل' ? `ل${replace.replace(/^ال/, 'ل')}` : replace
  }
}

/**
 * C's 1b: an Arabic row is locked (off, its switch ignored) while the engine
 * does not write Arabic or its new wording is empty, and its note says which.
 */
function arabicRowState(rule, fresh = false) {
  const writes = mockArabicWrite()
  const occurrences = rule.counts.occurrences
  const documents = rule.counts.documents
  const found = `בערבית נמצאו ${occurrences.toLocaleString('he-IL')} מופעים ב-${documents.toLocaleString('he-IL')} טפסים.`
  rule.locked = !writes || !String(rule.replace ?? '').trim()
  if (rule.locked) rule.enabled = false
  else if (fresh) rule.enabled = true
  // C's 7abf4460b: the proposal's note only while the wording is still the model's
  rule.note_he = !writes
    ? `${found} בשינוי הזה הם יישארו כמו שהם.`
    : rule.locked
      ? `${found} כדי לשנות גם אותם, כתבו כאן את הנוסח החדש בערבית.`
      : rule.looked_up
        // C's 3054e4374: a looked-up name says so, and the proposal too until the person writes their own
        ? (rule.proposed
            ? 'השם בערבית נמצא אוטומטית בטפסים, והנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק את שניהם לפני ההפעלה.'
            : 'השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.')
        : rule.proposed ? 'הנוסח החדש בערבית הוצע אוטומטית. כדאי לבדוק אותו לפני ההפעלה.' : null
}

function mockFlag(key) {
  try {
    return globalThis.localStorage?.getItem(key) === '1'
  }
  catch {
    return false
  }
}

function mockArabicLookup() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-arabic-lookup') === '1'
  }
  catch {
    return false
  }
}

function mockArabicEmpty() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-arabic-empty') === '1'
  }
  catch {
    return false
  }
}

/** The parts of a request the studio cannot do, said plainly, as the API does. */
function unsupportedParts(text) {
  const parts = []
  if (/צבע|גופן|עיצוב|הדגשה/.test(text)) {
    parts.push({ text_he: 'שינוי עיצוב (צבע, גופן)', reason_he: 'הסטודיו משנה טקסט, לוגו ותאריך גרסה, לא עיצוב.', alternative_he: 'אפשר להוריד את המסמכים כ-Word ולשנות שם.' })
  }
  if (/תרגמ|תרגום|לאנגלית|לערבית/.test(text)) {
    parts.push({ text_he: 'תרגום המסמך', reason_he: 'תרגום של טופס רשמי צריך מתרגם ובדיקה משפטית.', alternative_he: 'אפשר לסמן את המסמכים לטיפול ידני.' })
  }
  return parts
}

function summaryForRules(rules) {
  const parts = []
  if (rules.some(rule => rule.id === 'r1')) parts.push('להחליף את "המוסד לביטוח לאומי" ב"הביטוח הלאומי"')
  if (rules.some(rule => rule.id === 'r2')) parts.push('להחליף את הלוגו')
  if (rules.some(rule => rule.id === 'r3')) parts.push('להוסיף בתחתית את השורה "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"')
  if (rules.some(rule => rule.id === 'r4')) parts.push('לעדכן את תאריך הגרסה ל־10.2026 בטפסים שישתנו')
  if (rules.some(rule => rule.id === 'r5')) parts.push('להחליף את מספר הטלפון בכל צורות הכתיבה')
  if (rules.some(rule => rule.id === 'r7')) parts.push('למחוק את "בפקס" מהוראות המשלוח')
  if (rules.some(rule => rule.id === 'r6')) parts.push('למחוק את השורות שבהן מופיע "פקס"')
  if (!parts.length) return 'הבנו, אבל אין במתווה שינוי שאפשר לבצע.'
  return `הבנו: ${parts.join(', ')}.`
}

function createRun(state, body = {}) {
  const docs = body.document_ids?.length
    ? docsByIds(state, body.document_ids)
    : applyDocumentFilter(state.documents, body.filter ?? {})
  const run = {
    id: uid('run', `${state.workspaceId}:${body.instruction}`),
    instruction: body.instruction || 'עדכנו את המסמכים לפי כללי המותג החדשים',
    status: 'planning',
    plan_status: 'compiling',
    plan_error: null,
    plan: null,
    scope: { document_count: docs.length },
    options: { notify_email: false },
    counts: { ...DEFAULT_COUNTS, total: docs.length },
    eta_seconds: null,
    created_by: { name: 'דנה כהן' },
    created_at: nowIso(),
    started_at: null,
    finished_at: null,
    rolled_back_at: null,
    _createdAt: Date.now(),
    _scopeIds: docs.map(doc => doc.id),
    _items: [],
    _occurrences: null,
  }
  state.runs.unshift(run)
  refreshRun(state, run)
  return { run: publicRun(run) }
}

function runOrFail(state, id) {
  const run = state.runs.find(entry => entry.id === id)
  if (!run) notFound('השינוי לא נמצא.')
  refreshRun(state, run)
  return run
}

function listRuns(state, query = {}) {
  const runs = [...state.runs]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map(publicRun)
  return paginate(runs, query, 20)
}

function occurrenceClass(index) {
  const roll = index % 100
  if (roll < 70) return 'brand_reference'
  if (roll < 82) return 'legal_instrument'
  if (roll < 90) return 'law_citation'
  return 'other_entity'
}

function occurrenceContext(entryClass, doc) {
  if (entryClass === 'law_citation') {
    return { before: 'בהתאם להוראות סעיף 8 של', match: 'חוק הביטוח הלאומי', after: 'ולתקנות שהותקנו מכוחו' }
  }
  if (entryClass === 'legal_instrument') {
    return { before: 'אני נותן בזה הרשאה בלתי חוזרת אל', match: 'המוסד', after: 'לקבל מידע רפואי בענייני' }
  }
  if (entryClass === 'other_entity') {
    return { before: 'אם קיבלת הודעה דומה מגורם אחר שאינו', match: 'המוסד', after: 'יש לצרף העתק מלא' }
  }
  return { before: `בטופס ${doc.form_code} יש לשלוח את הבקשה אל`, match: 'המוסד', after: 'כדי שנוכל לבדוק את זכאותך`'.replace('`', '') }
}

function buildOccurrences(state, run) {
  if (run._occurrences) return run._occurrences
  const docs = docsByIds(state, run._scopeIds)
  const rows = []
  docs.forEach((doc) => {
    const count = Math.min(3, doc.health?.old_name?.variants?.['המוסד'] ?? doc.health?.old_name?.total ?? 0)
    for (let local = 0; local < count; local += 1) {
      const index = rows.length
      const contextClass = occurrenceClass(index)
      const context = occurrenceContext(contextClass, doc)
      const protectedRow = contextClass === 'law_citation'
      const keep = protectedRow || contextClass === 'legal_instrument'
      rows.push({
        id: `occ-${run.id}-${index + 1}`,
        rule_id: 'r1',
        pattern: context.match,
        document: { id: doc.id, title: doc.title, form_code: doc.form_code },
        page: 1 + (hashString(`${doc.id}:${index}`) % doc.page_count),
        before: context.before,
        match: context.match,
        after: context.after,
        context_class: contextClass,
        suggestion: {
          decision: keep ? 'keep' : 'replace',
          replacement: keep ? '' : 'הביטוח הלאומי',
          confidence: keep ? 0.9 : 0.94,
          reason_he: protectedRow ? 'ציטוט של חוק או תקנות – השם נשאר כפי שהוא.' : (keep ? 'טקסט משפטי – השם נשאר ללא שינוי ומסומן לבדיקה.' : 'השם המלא – מוחלף לפי הכלל.'),
        },
        decision: null,
        protected: protectedRow,
      })
    }
  })
  run._occurrences = rows.slice(0, 240)
  return run._occurrences
}

function listOccurrences(state, runId, query = {}) {
  const run = runOrFail(state, runId)
  let rows = buildOccurrences(state, run)
  if (query.class) rows = rows.filter(row => row.context_class === query.class)
  if (query.decision === 'undecided') rows = rows.filter(row => !row.decision)
  if (query.decision === 'replace' || query.decision === 'keep') rows = rows.filter(row => row.decision === query.decision)
  const summarySource = buildOccurrences(state, run)
  const page = paginate(rows, { ...query, per_page: query.per_page ?? 25 }, 25)
  return {
    ...page,
    summary: {
      total: summarySource.length,
      undecided: summarySource.filter(row => !row.decision).length,
      legal: summarySource.filter(row => row.context_class === 'legal_instrument').length,
      protected: summarySource.filter(row => row.protected).length,
    },
  }
}

function updatePlan(state, runId, body = {}) {
  const run = runOrFail(state, runId)
  if (!run.plan) notFound('המתווה עדיין לא מוכן.')
  if (Array.isArray(body.rules)) {
    body.rules.forEach((patch) => {
      const rule = run.plan.rules.find(entry => entry.id === patch.id)
      if (!rule) return
      if (patch.enabled !== undefined && !rule.locked) rule.enabled = patch.enabled === true
      if (patch.replace !== undefined) {
        // The person's own wording: no longer the model's proposal, and left off until switched on
        rule.replace = patch.replace ?? ''
        rule.proposed = false
      }
      if (rule.language === 'ar') {
        arabicVariants(rule)
        arabicRowState(rule)
      }
      if (patch.text !== undefined) rule.text = patch.text
      if (patch.value !== undefined) rule.value = patch.value
      if (patch.legal_contexts !== undefined) rule.legal_contexts = patch.legal_contexts
    })
  }
  if (body.answers && typeof body.answers === 'object') {
    run.plan.questions.forEach((question) => {
      if (Object.hasOwn(body.answers, question.id)) question.answer = body.answers[question.id]
    })
  }
  const occurrences = buildOccurrences(state, run)
  if (body.decisions && typeof body.decisions === 'object') {
    Object.entries(body.decisions).forEach(([id, decision]) => {
      const row = occurrences.find(entry => entry.id === id)
      if (row && !row.protected && ['replace', 'keep'].includes(decision)) row.decision = decision
    })
  }
  if (body.accept_suggestions) {
    const classFilter = body.accept_suggestions.class
    occurrences.forEach((row) => {
      if (row.protected) return
      if (classFilter && row.context_class !== classFilter) return
      row.decision = row.suggestion.decision
    })
  }
  return { run: publicRun(run) }
}

function enabledRule(run, id) {
  return run.plan?.rules?.find(rule => rule.id === id && rule.enabled !== false)
}

function makeRunItem(run, doc, index, includePages) {
  const random = mulberry32(hashString(`${run.id}:${doc.id}:${index}`))
  const roll = random()
  const grade = roll < 0.95 ? 'green' : (roll < 0.98 ? 'yellow' : (roll < 0.99 ? 'red' : 'unchanged'))
  const status = grade
  // Like the API: an unchanged document has no grade of its own, while QA
  // may still call it green.
  const itemGrade = grade === 'unchanged' ? null : grade
  const qaGrade = grade === 'unchanged' ? 'green' : grade
  const hasWhatsapp = Boolean(enabledRule(run, 'r3'))
  const afterOldName = !enabledRule(run, 'r1')
  const afterOldLogo = !enabledRule(run, 'r2')
  const pages = includePages ? [{
    page: 1,
    before_url: pageSvg({ title: doc.title, code: doc.form_code, version: doc.version_label, oldName: true, oldLogo: true, whatsapp: doc.health?.whatsapp === true, seed: doc.id, lang: doc.language }),
    after_url: pageSvg({ title: doc.title, code: doc.form_code, version: enabledRule(run, 'r4')?.value ?? doc.version_label, oldName: afterOldName, oldLogo: afterOldLogo, whatsapp: hasWhatsapp, seed: doc.id, lang: doc.language }),
    width: 595,
    height: 842,
    // Marked where the request changes the page, as the engine's boxes are.
    boxes: pageBoxes({
      orgName: !afterOldName,
      emblem: !afterOldLogo,
      whatsapp: hasWhatsapp,
      faxLine: ['r5', 'r6', 'r7'].some(id => enabledRule(run, id)),
      version: Boolean(enabledRule(run, 'r4')),
    }),
  }] : []
  // The yellows split three ways (a legal decision, a spot left as it was, a
  // layout question), and some legal ones carry a layout code too, which puts
  // them with the file problems: every filter has something to show, and the
  // split stays one per document.
  const yellowKind = grade !== 'yellow' ? null : ['legal', 'review', 'layout'][index % 3]
  const reviewReason = doc.language === 'ar'
    ? 'נוסח בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית'
    : 'מופע אחד נשאר ללא שינוי כי לא היה ודאי – לבדיקה.'
  const reasons = {
    green: [],
    yellow: {
      legal: ['מופע אחד בהקשר משפטי נשאר ללא שינוי – לבדיקה.'],
      review: [reviewReason],
      layout: ['לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה'],
    }[yellowKind],
    red: index % 2 === 0 ? ['תם הזמן – אפשר להריץ שוב'] : ['הקובץ המקורי נשמר ללא שינוי.'],
    unchanged: ['לא נמצא מה לשנות במסמך הזה.'],
  }[grade]
  // Now and then a verified document carries a note, which is not an issue.
  const noted = grade === 'green' && index % 9 === 4
  const notes = noted ? ['שורה חדשה בגופן חלופי'] : []
  const reasonCodes = {
    green: noted ? ['font_fallback_new_line'] : [],
    yellow: {
      legal: index % 2 === 0 ? ['legal_review', 'no_room'] : ['legal_review'],
      review: ['review_needed'],
      layout: ['no_room'],
    }[yellowKind],
    red: index % 2 === 0 ? ['timeout'] : ['font_glyphs_missing'],
    unchanged: [],
  }[grade]
  return {
    id: `item-${run.id}-${doc.id}`,
    document: {
      id: doc.id,
      title: doc.title,
      form_code: doc.form_code,
      format: doc.format,
      thumbnail_url: thumbnailFor(doc),
    },
    status,
    grade: itemGrade,
    qa: {
      grade: qaGrade,
      reasons_he: reasons,
      reason_codes: reasonCodes,
      notes_he: notes,
      checks: [
        { id: 'text', ok: grade !== 'red', label_he: 'הטקסט עודכן ונבדק' },
        { id: 'raster', ok: grade !== 'red', label_he: 'השוואה חזותית תקינה' },
        { id: 'accessibility', ok: grade !== 'red', label_he: 'מבנה נגישות נשמר' },
      ],
    },
    changes: grade === 'unchanged' ? [] : changesForRun(run, doc),
    pages,
    error: grade === 'red' ? 'הקובץ המקורי נשמר ללא שינוי.' : null,
    finished_at: nowIso(),
    updated_at: nowIso(),
  }
}

function changesForRun(run, doc) {
  const changes = []
  if (enabledRule(run, 'r1')) changes.push({ rule_id: 'r1', page: 1, before: 'המוסד לביטוח לאומי', after: 'הביטוח הלאומי' })
  if (enabledRule(run, 'r2')) changes.push({ rule_id: 'r2', page: 1, before: 'סמל ישן', after: 'סמל חדש' })
  if (enabledRule(run, 'r3')) changes.push({ rule_id: 'r3', page: doc.page_count, before: '', after: enabledRule(run, 'r3').text })
  if (enabledRule(run, 'r4')) changes.push({ rule_id: 'r4', page: doc.page_count, before: doc.version_label, after: enabledRule(run, 'r4').value })
  const number = enabledRule(run, 'r5')?.pairs?.[0]
  if (number) changes.push({ rule_id: 'r5', page: 1, before: number.find, after: number.replace })
  if (enabledRule(run, 'r6')) changes.push({ rule_id: 'r6', page: 1, before: 'פקס: 02-6709000', after: '' })
  if (enabledRule(run, 'r7')) changes.push({ rule_id: 'r7', page: 1, before: 'בדואר, בפקס או', after: 'בדואר או' })
  return changes
}

async function previewRun(state, runId, body = {}) {
  const run = runOrFail(state, runId)
  run.status = 'previewing'
  run.preview = { status: 'working', items: [] }
  await wait(PREVIEW_DELAY_MS)
  const scopeDocs = body.document_ids?.length ? docsByIds(state, body.document_ids) : docsByIds(state, run._scopeIds)
  const preferred = ['972', '8003']
    .map(code => scopeDocs.find(doc => doc.form_code === code))
    .filter(Boolean)
  const samples = [...preferred, ...scopeDocs.filter(doc => !preferred.some(sample => sample.id === doc.id))].slice(0, 3)
  const items = samples.map((doc, index) => {
    const item = makeRunItem(run, doc, index, true)
    if (index === 1 && item.qa.grade === 'green') {
      item.status = 'yellow'
      item.qa.grade = 'yellow'
      item.qa.reasons_he = ['לא נמצאה בקובץ כותרת תחתונה שלידה אפשר להוסיף את השורה החדשה']
      item.qa.reason_codes = ['no_room']
    }
    return item
  })
  run.preview = { status: 'ready', items }
  run.status = 'ready'
  return { items }
}

function startRun(state, runId, body = {}) {
  const run = runOrFail(state, runId)
  run.status = 'running'
  run.started_at = nowIso()
  run.finished_at = null
  run.options.notify_email = body.notify_email === true
  run._startedAt = Date.now()
  run._items = []
  run.counts = { ...DEFAULT_COUNTS, total: run.scope.document_count }
  run.eta_seconds = Math.ceil(run.counts.total / RUN_RATE_PER_SECOND)
  return { run: publicRun(run) }
}

function progressRun(state, runId) {
  const run = runOrFail(state, runId)
  const recent = run._items.filter(Boolean).slice(-12).map(stripPages)
  return {
    status: run.status,
    counts: run.counts,
    eta_seconds: run.eta_seconds,
    started_at: run.started_at,
    finished_at: run.finished_at,
    recent,
  }
}

function stripPages(item) {
  return { ...item, pages: [] }
}

function listItems(state, runId, query = {}) {
  const run = runOrFail(state, runId)
  let items = run._items.filter(Boolean)
  if (query.grade && !['green', 'yellow', 'red'].includes(query.grade)) throw makeError(422, 'The selected grade is invalid.')
  if (query.grade) items = items.filter(item => item.grade === query.grade)
  if (query.status) items = items.filter(item => item.status === query.status)
  if (query.reason) items = items.filter(item => inReasonBucket(item, query.reason))
  return paginate(items, { ...query, per_page: query.per_page ?? 25 }, 25)
}

function updateItemDecision(state, runId, itemId, decision) {
  const run = runOrFail(state, runId)
  const item = run._items.find(entry => entry?.id === itemId) ?? state.itemById.get(itemId)
  if (!item) notFound('המסמך לא נמצא בשינוי הזה.')
  if (!['green', 'yellow'].includes(item.status)) throw makeError(409, 'אי אפשר לאשר או לדחות את המסמך הזה כרגע.')
  item.status = decision
  item.updated_at = nowIso()
  if (decision === 'approved') takeApproval(state, run, item)
  recalcCounts(run)
  return { item }
}

// What a document read before its approval, to put back on undo (kept off the item, which is served as is).
const healthBefore = new WeakMap()

/**
 * An approved document takes its request's changes, as the API's new current
 * version does, so what the saved questions count moves with it ("השאלות
 * שלי": fewer forms with the old name). Undo puts the document back.
 */
function takeApproval(state, run, item) {
  const doc = state.documents.find(entry => entry.id === item.document?.id)
  if (!doc) return
  if (!healthBefore.has(item)) healthBefore.set(item, structuredClone(doc.health ?? {}))
  const rules = (run.plan?.rules ?? []).filter(rule => rule.enabled !== false)
  const renamesOldName = rules.some(rule => ['rename_entity', 'replace_text'].includes(rule.type)
    && /מוסד|ביטוח לאומי/.test([rule.find, ...(rule.pairs ?? []).map(pair => pair.find)].join(' ')))
  const replacesLogo = rules.some(rule => rule.type === 'replace_logo')
  doc.health = {
    ...doc.health,
    ...(renamesOldName ? { old_name: { ...doc.health?.old_name, total: 0 } } : {}),
    ...(replacesLogo ? { old_logo: false } : {}),
  }
}

function undoApproval(state, item) {
  const doc = state.documents.find(entry => entry.id === item.document?.id)
  if (doc && healthBefore.has(item)) doc.health = healthBefore.get(item)
  healthBefore.delete(item)
}

function approveGreen(state, runId) {
  const run = runOrFail(state, runId)
  let approved = 0
  run._items.filter(Boolean).forEach((item) => {
    if (item.status === 'green') {
      item.status = 'approved'
      item.updated_at = nowIso()
      takeApproval(state, run, item)
      approved += 1
    }
  })
  recalcCounts(run)
  return { approved, run: publicRun(run) }
}

// POST /runs/{id}/retry-failed: only the red documents run again; the rest of
// the run keeps its results. 202 {run, message}, or 409 nothing_to_retry.
function retryFailed(state, runId) {
  const run = runOrFail(state, runId)
  const failed = run._items.filter(item => item?.grade === 'red')
  if (!failed.length) {
    const error = makeError(409, 'אין מסמכים שנכשלו להרצה חוזרת.')
    error.data.code = 'nothing_to_retry'
    throw error
  }
  failed.forEach((item) => {
    item.status = 'processing'
    item.grade = null
    item.qa = { ...item.qa, grade: null, reasons_he: [], reason_codes: [] }
    item.error = null
    item.finished_at = null
  })
  run._retry = { ids: failed.map(item => item.id), at: Date.now(), done: 0 }
  run.status = 'running'
  run.finished_at = null
  run.eta_seconds = Math.ceil(failed.length / RUN_RATE_PER_SECOND)
  recalcCounts(run)
  return { run: publicRun(run), message: 'המסמכים שנכשלו נשלחו להרצה חוזרת.' }
}

function refreshRetry(run) {
  const retry = run._retry
  const due = Math.min(retry.ids.length, Math.floor(((Date.now() - retry.at) / 1000) * RUN_RATE_PER_SECOND))
  retry.ids.slice(retry.done, due).forEach((itemId) => {
    const item = run._items.find(candidate => candidate?.id === itemId)
    if (!item) return
    item.status = 'green'
    item.grade = 'green'
    item.qa = { ...item.qa, grade: 'green', reasons_he: [], reason_codes: [], checks: (item.qa.checks ?? []).map(check => ({ ...check, ok: true })) }
    item.finished_at = nowIso()
    item.updated_at = nowIso()
  })
  retry.done = Math.max(retry.done, due)
  recalcCounts(run)
  if (retry.done >= retry.ids.length) {
    run._retry = null
    run.status = run.counts.red > 0 || run.counts.yellow > 0 ? 'completed_with_issues' : 'completed'
    run.finished_at = nowIso()
    run.eta_seconds = 0
  } else {
    run.eta_seconds = Math.ceil((retry.ids.length - retry.done) / RUN_RATE_PER_SECOND)
  }
}

function cancelRun(state, runId) {
  const run = runOrFail(state, runId)
  if (run.status === 'running') {
    refreshRunningRun(state, run)
    run.status = 'cancelled'
    run.finished_at = nowIso()
    run.eta_seconds = 0
  }
  return { run: publicRun(run) }
}

function rollbackRun(state, runId) {
  const run = runOrFail(state, runId)
  run.status = 'rolled_back'
  run.rolled_back_at = nowIso()
  run.finished_at = run.finished_at ?? nowIso()
  run._items.filter(Boolean).forEach((item) => {
    if (item.status === 'approved') undoApproval(state, item)
    if (['green', 'yellow', 'approved'].includes(item.status)) item.status = 'rolled_back'
  })
  if (run._items.some(Boolean)) recalcCounts(run)
  return { run: publicRun(run) }
}

/**
 * POST /exports/list: an answer's forms as one sheet. The stand-in writes a
 * CSV (the API writes .xlsx), from the answer's turn, the forms given, or a
 * query worked out again; 404 for an unknown turn, 422 when empty or too long.
 */
function createListExport(state, body = {}) {
  let docs = []
  let title = String(body.title_he ?? '').trim()
  if (body.turn_id) {
    const turn = state.turns?.get(body.turn_id)
    if (!turn) notFound('התשובה לא נמצאה.')
    const message = turn.result ?? turn._final
    docs = docsByIds(state, message?.document_ids ?? [])
    title = title || turn._text || message?.interpretation_he || ''
  }
  else if (Array.isArray(body.document_ids) && body.document_ids.length) {
    docs = docsByIds(state, body.document_ids)
  }
  else if (body.query) {
    docs = evaluateQuery(state, body.query, state.documents)
  }
  if (!docs.length) throw makeError(422, 'לא נבחרו מסמכים לייצוא.')
  if (docs.length > 2000) throw makeError(422, 'אפשר לייצא עד 2,000 מסמכים בכל פעם.')
  const cell = value => `"${String(value ?? '').replace(/"/g, '""')}"`
  const rows = [
    [title || 'רשימת טפסים'],
    [`${docs.length.toLocaleString('he-IL')} טפסים`],
    ['מספר טופס', 'שם הטופס', 'תיקייה', 'פורמט', 'תאריך גרסה', 'שפה', 'קישור לטופס'],
    ...docs.map(doc => [doc.form_code, doc.title, doc.folder, doc.format, doc.version_label, doc.language, `/studio/documents/${doc.id}`]),
  ]
  const csv = `\uFEFF${rows.map(row => row.map(cell).join(',')).join('\r\n')}`
  return {
    url: `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`,
    expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    filename: `studio-list-${new Date().toISOString().slice(0, 10)}.csv`,
    count: docs.length,
  }
}

function createExport(state, body = {}) {
  const docs = body.document_ids?.length ? docsByIds(state, body.document_ids) : applyDocumentFilter(state.documents, body.filter ?? {})
  const id = uid('export', state.workspaceId)
  const job = {
    id,
    status: 'queued',
    url: null,
    document_count: docs.length,
    // The changed DOC files, as the API counts them: one kept as DOCX, one with its layout to check.
    ...(() => {
      const docFiles = docs.filter(doc => String(doc.format ?? '').toLowerCase() === 'doc').length
      return { converted: Math.max(0, docFiles - 3), kept_docx: docFiles > 0 ? 1 : 0, converted_with_note: docFiles > 1 ? 1 : 0, conversion_failed: docFiles > 2 ? 1 : 0 }
    })(),
    expires_at: new Date(Date.now() + (24 * 60 * 60 * 1000)).toISOString(),
    _createdAt: Date.now(),
  }
  state.exports.set(id, job)
  return { export: publicExport(job) }
}

function publicExport(job) {
  const elapsed = Date.now() - job._createdAt
  if (elapsed > 3000) {
    job.status = 'ready'
    job.url = dataUrl('\ufeffמסמך,סטטוס\nדוגמה,הוכן\n', 'text/csv')
  } else if (elapsed > 800) {
    job.status = 'running'
  }
  return {
    id: job.id,
    status: job.status,
    url: job.url,
    document_count: job.document_count,
    converted: job.converted ?? 0,
    kept_docx: job.kept_docx ?? 0,
    converted_with_note: job.converted_with_note ?? 0,
    conversion_failed: job.conversion_failed ?? 0,
    expires_at: job.expires_at,
  }
}

function getExport(state, id) {
  const job = state.exports.get(id)
  if (!job) notFound('הייצוא לא נמצא.')
  return { export: publicExport(job) }
}

function templates() {
  return {
    data: [
      {
        id: 'btl-standard',
        name: 'התבנית הארגונית: טופס רגיל',
        description: 'כותרת עם הסמל, שורת אגף, תחתית עם מספר טופס והצהרה סטנדרטית',
        thumbnail_url: pageSvg({ title: 'טופס סטנדרטי', code: '900', version: '10.2026', oldName: false, oldLogo: false, whatsapp: true, seed: 'template-standard' }),
      },
      {
        id: 'btl-declaration',
        name: 'תבנית הצהרה קצרה',
        description: 'עמוד הצהרה קצר עם פרטי מבקש, תיאור הבקשה וחתימה',
        thumbnail_url: pageSvg({ title: 'הצהרה קצרה', code: '901', version: '10.2026', oldName: false, oldLogo: false, whatsapp: true, seed: 'template-declaration' }),
      },
    ],
  }
}

function generateSpec(messages = []) {
  const userMessages = messages.filter(message => message.role !== 'assistant').map(message => message.content ?? '')
  const first = userMessages[0] || 'טופס חדש'
  const title = first.slice(0, 70).replace(/[.?!]$/, '') || 'טופס חדש'
  const allText = userMessages.join(' ')
  const rows = [[
    { type: 'text', label: 'שם משפחה' },
    { type: 'text', label: 'שם פרטי' },
    { type: 'id_number', label: 'מספר זהות', check_digit: true },
  ]]
  if (/כתובת/.test(allText)) rows.push([{ type: 'text', label: 'כתובת' }, { type: 'text', label: 'יישוב' }])
  if (/טלפון/.test(allText)) rows.push([{ type: 'text', label: 'טלפון' }, { type: 'text', label: 'דואר אלקטרוני' }])
  if (/חשבון בנק|בנק/.test(allText)) rows.push([{ type: 'text', label: 'בנק' }, { type: 'text', label: 'סניף' }, { type: 'text', label: 'מספר חשבון' }])
  const signatures = /חתימה/.test(allText) ? [{ role: 'המבקש' }, { role: 'פקיד קבלה' }] : [{ role: 'המבקש' }]
  return {
    title,
    to: 'הביטוח הלאומי',
    from: 'המבקש',
    // The API gives every section an id (`s1`…), as it gives the engine; the sections it drew come back with it
    sections: [{ id: 's1', n: 1, title: 'פרטי המבקש', rows }],
    declaration: 'default',
    signatures,
    form_code: 'בל/9xx',
    version_label: '10.2026',
  }
}

function generateTurn(state, body = {}) {
  const generatedId = body.generated_form_id || uid('generated', state.workspaceId)
  const spec = generateSpec(body.messages ?? [])
  const url = pageSvg({ title: spec.title, code: '9xx', version: spec.version_label, oldName: false, oldLogo: false, whatsapp: true, seed: generatedId })
  const existing = state.generated.get(generatedId) ?? { id: generatedId, messages: [] }
  existing.messages = body.messages ?? []
  existing.spec = spec
  existing.pages = [{ page: 1, url }]
  state.generated.set(generatedId, existing)
  return {
    generated_form_id: generatedId,
    reply_he: existing.messages.length > 1 ? 'שאר הטופס לא השתנה.' : `הכנו את הטופס "${spec.title}".`,
    spec,
    pages: existing.pages,
    // As the engine says where it drew each section (a slot per section, in order; `n` the bar's number): a stand-in place down the page
    sections: spec.sections.map((section, index) => ({
      id: section.id ?? null,
      n: Number.isInteger(section.n) ? section.n : null,
      title: section.title,
      boxes: [{ page: 1, x: 0.0714, y: Number((0.2046 + index * 0.17).toFixed(4)), w: 0.8571, h: 0.1542 }],
    })),
    docx_url: dataUrl('DOCX placeholder', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    pdf_url: dataUrl('PDF placeholder', 'application/pdf'),
  }
}

function saveGenerated(state, id) {
  const generated = state.generated.get(id)
  if (!generated) notFound('הטופס לא נמצא.')
  const docId = uid('doc', `${state.workspaceId}:${id}`)
  const versionId = `ver-${docId}-1`
  const doc = {
    id: docId,
    title: generated.spec.title,
    original_filename: `${docId}.pdf`,
    folder: 'טפסים חדשים',
    format: 'pdf',
    language: 'he',
    form_code: generated.spec.form_code.replace('בל/', ''),
    version_label: generated.spec.version_label,
    page_count: 1,
    page_size: 'A4',
    producer: 'Formy Document Studio',
    tagged: true,
    status: 'ready',
    error: null,
    health: cleanHealth(),
    thumbnail_url: generated.pages[0].url,
    current_version: { id: versionId, number: 1, created_at: nowIso() },
    paired_document_id: null,
    updated_at: nowIso(),
    created_at: nowIso(),
  }
  state.documents.unshift(doc)
  state.versions.set(doc.id, [{
    id: versionId,
    number: 1,
    created_at: doc.created_at,
    created_by: { name: 'דנה כהן' },
    run: null,
    size: 98000,
    format: 'pdf',
    page_count: 1,
    sha256: hashString(`${doc.id}:generated`).toString(16).padStart(64, '0'),
    is_current: true,
    thumbnail_url: doc.thumbnail_url,
  }])
  generated.document_id = doc.id
  return { document: serializeDocument(doc) }
}

// --- Chat and checks (studio v2) ----------------------------------------------

/** Each thinking step's time; `formy:studio-mock-slow` stretches it, to see the line a long step earns. */
function thinkStepMs() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-slow') ? 12000 : 550
  } catch {
    return 550
  }
}

function checkById(state, id) {
  return state?.checks?.find(check => check.id === id) ?? null
}

// --- Hebrew and Arabic (R4 #1) ------------------------------------------------------

/** The other-language wording the library prints for a term, as the API confirms it (count > 0). */
const ARABIC_EQUIVALENTS = [{ he: /מוסד|ביטוח לאומי/, ar: 'مؤسسة التأمين الوطني' }]

// `formy:studio-mock-arabic-write` = '1': the engine writes Arabic (A's 1b), so the Arabic row is on.
function mockArabicWrite() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-arabic-write') === '1'
  } catch {
    return false
  }
}

function docHash(doc) {
  return [...String(doc.id)].reduce((total, char) => total + char.charCodeAt(0), 0)
}

/** An Arabic form printing a wording: the stand-in's library has the old name in two of every three. */
function matchesArabic(doc, phrase) {
  if (doc.language !== 'ar') return false
  const text = String(phrase ?? '')
  if (/التأمين الوطني/.test(text)) return docHash(doc) % 3 !== 0
  return text.length > 1 && doc.title.includes(text)
}

/** The languages a term is found in on a form ('he', 'ar'), within the ones asked. */
function termLanguages(doc, term, languages = ['he', 'ar']) {
  const found = []
  if (languages.includes('he') && doc.language !== 'ar' && matchesPhrase(doc, term.phrase)) found.push('he')
  if (languages.includes('ar') && (term.equivalents ?? []).some(equivalent => equivalent.language === 'ar' && matchesArabic(doc, equivalent.phrase))) found.push('ar')
  return found
}

/**
 * A question's terms with their Arabic wording, counted over the scope, when the library prints it.
 * `only` (POST /query `arabic_for`): just those phrases; a first answer gives every term its Arabic.
 */
function withEquivalents(query, scopeDocs, only = null) {
  const squash = text => String(text ?? '').replace(/\s+/g, ' ').trim()
  const add = (term) => {
    if (!term?.phrase || Array.isArray(term.equivalents)) return term
    if (only && !only.some(phrase => squash(phrase) === squash(term.phrase))) return term
    const known = ARABIC_EQUIVALENTS.find(entry => entry.he.test(term.phrase))
    if (!known) return term
    const count = scopeDocs.filter(doc => matchesArabic(doc, known.ar)).length
    return count ? { ...term, equivalents: [{ language: 'ar', phrase: known.ar, count }] } : term
  }
  return {
    ...query,
    all: (query.all ?? []).map(condition => (condition.not ? { not: add(condition.not) } : add(condition))),
    any: (query.any ?? []).map(add),
  }
}

/** Counts each equivalent afresh, as the API does after an edit. */
function recountEquivalents(query, scopeDocs) {
  const count = term => (Array.isArray(term?.equivalents)
    ? { ...term, equivalents: term.equivalents.map(equivalent => ({ ...equivalent, count: scopeDocs.filter(doc => matchesArabic(doc, equivalent.phrase)).length })).filter(equivalent => equivalent.count > 0) }
    : term)
  return {
    ...query,
    all: (query.all ?? []).map(condition => (condition.not ? { not: count(condition.not) } : count(condition))),
    any: (query.any ?? []).map(count),
  }
}

function matchesPhrase(doc, phrase) {
  const text = String(phrase ?? '')
  if (/פקס/.test(text)) return doc.health?.fax === true
  if (/וואטסאפ/.test(text)) return doc.health?.whatsapp === true
  if (/מוסד|ביטוח לאומי/.test(text)) return (doc.health?.old_name?.total ?? 0) > 0
  if (/לוגו/.test(text)) return doc.health?.old_logo === true
  const haystack = `${doc.title} ${doc.form_code} ${doc.original_filename} ${doc.folder ?? ''}`
  return text.length > 1 && haystack.includes(text)
}

function versionYear(doc) {
  return Number(String(doc.version_label ?? '').split('.')[1]) || 9999
}

function matchesCheck(doc, check) {
  if (!check) return true
  const health = { old_name: 'old_name', old_logo: 'old_logo', fax_no_whatsapp: 'fax_no_whatsapp', untagged_pdf: 'untagged', outdated_version: 'outdated_year' }[check.id]
  if (health) return matchesHealth(doc, health)
  if (check.kind === 'phrase_present') return matchesPhrase(doc, check.params?.phrase)
  if (check.kind === 'phrase_absent') return !matchesPhrase(doc, check.params?.phrase)
  if (check.kind === 'contains_but_not') return matchesPhrase(doc, check.params?.phrase) && !matchesPhrase(doc, check.params?.without)
  if (check.kind === 'old_logo') return doc.health?.old_logo === true
  if (check.kind === 'untagged_pdf') return doc.format === 'pdf' && doc.tagged === false
  if (check.kind === 'version_before') return versionYear(doc) < Number(check.params?.year ?? 0)
  if (check.kind === 'query') return evaluateQuery({ documents: [doc] }, check.params?.query ?? {}, [doc]).length === 1
  return false
}

function publicCheck(state, check) {
  return {
    ...check,
    count: state.documents.filter(doc => matchesCheck(doc, check)).length,
    total: state.documents.length,
    removable: true,
  }
}

function createCheck(state, body = {}) {
  let spec = null
  // A pinned check is defined by the reading of its answer, as the API does.
  let reading = ''
  // The person's own question, kept with a check pinned from an answer (`question_he`).
  let question = null
  if (body.message_id) {
    // The client pins by turn id, as the API documents; older stored answers by message id.
    const turn = state.turns?.get(body.message_id)
    question = turn?._text ?? null
    const message = turn
      ? (turn.result ?? turn._final)
      : state.conversations.flatMap(conversation => conversation.messages).find(entry => entry.id === body.message_id)
    spec = message?._final?.check ?? message?.check ?? null
    reading = message?._final?.interpretation_he ?? message?.interpretation_he ?? ''
  } else if (body.kind) {
    spec = { kind: body.kind, params: body.params ?? {}, label_he: body.label_he ?? '' }
    reading = body.label_he ?? ''
  }
  if (!spec) throw makeError(422, 'אי אפשר לשמור את התשובה הזו כבדיקה.')
  const existing = state.checks.find(check => check.kind === spec.kind && JSON.stringify(check.params) === JSON.stringify(spec.params))
  if (existing) return { check: publicCheck(state, existing) }
  const check = { id: uid('check', `${spec.kind}:${JSON.stringify(spec.params)}`), kind: spec.kind, params: spec.params, label_he: spec.label_he, description_he: reading || spec.label_he, question_he: question, default: false }
  state.checks.push(check)
  return { check: publicCheck(state, check) }
}

function removeCheck(state, id) {
  const before = state.checks.length
  state.checks = state.checks.filter(check => check.id !== id)
  if (state.checks.length === before) notFound('הבדיקה לא נמצאה.')
  return null
}

const ID_WORDINGS = ['מספר זהות', "מס' זהות", 'ת.ז.', 'תעודת זהות']

/** The forms a request names by number ("טופס 972", "בל/8003"), in order. */
function namedFormCodes(text) {
  const codes = []
  for (const match of String(text).matchAll(/(?:טופס|בטופס|לטופס|מטופס|וטופס|בל\/)\s*(?:בל\/)?(\d{2,5})/g)) {
    if (!codes.includes(match[1])) codes.push(match[1])
  }
  return codes
}

function classifyChat(text) {
  // A form as an online form: imported into Formy as a draft, not changed here.
  if (/(טופס מקוון|טפסים מקוונים|לטופס אונליין)/.test(text)) return 'create_form'
  if (/(צבע|גופן|עיצוב|תרגמ|תרגום|נסחו מחדש|כתבו מחדש|שגיאות כתיב)/.test(text) && !/(החליפו|הסירו|שנו)\s+את\s+(שם|מספר|הלוגו|שורת|")/.test(text)) return 'unsupported'
  // What a named form says (or the difference between two): read from the form itself.
  if (namedFormCodes(text).length && /(מה|סכמו|סכם|תסכמו|השוו|ההבדל|איפה|היכן|לצרף|לחתום|מי ממלא|עד מתי)/.test(text) && !/(החליפו|שנו|הסירו|מחקו|הוסיפו|עדכנו|אחדו)/.test(text)) return 'document'
  if (/^(אילו|איזה|כמה|באילו|באיזה|מה|מי|האם|הראו|מצאו|חפשו)/.test(text) || /\?\s*$/.test(text)) return 'question'
  if (/^(תעדכנו|עדכנו|החליפו) את (מספר )?(ה)?טלפון\s*$/.test(text) || /^(תחליפו|החליפו) את השם\s*$/.test(text)) return 'clarify'
  if (/(החליפו|שנו|הסירו|מחקו|הוסיפו|עדכנו|אחדו)/.test(text)) return 'change'
  return 'clarify'
}

// --- What a form says ---------------------------------------------------------------

const PAGE_PT = { width: 595, height: 842 }

/** A form's main copy (Hebrew, a PDF first) and its other copies. */
function formCopies(state, code) {
  const copies = state.documents.filter(doc => String(doc.form_code) === String(code))
  const rank = doc => (doc.language === 'he' ? 0 : (doc.language === 'mixed' ? 1 : 2)) * 2 + (doc.format === 'pdf' ? 0 : 1)
  const [main, ...others] = [...copies].sort((a, b) => rank(a) - rank(b))
  return { main: main ?? null, others }
}

function versionKind(doc) {
  if (doc.language === 'ar') return 'בערבית'
  if (/נגיש/.test(doc.folder ?? '')) return 'נגישה'
  if (doc.format !== 'pdf') return 'קובץ Word'
  return 'עותק'
}

/** Where a line of the stand-in's page sits, in PDF points from the top-left, as the engine places a quote. */
function placedQuote(n, doc, text, rect) {
  return { n, document_id: doc.id, text, page: 1, rects: [rect], page_width_pt: PAGE_PT.width, page_height_pt: PAGE_PT.height }
}

function titleQuote(n, doc) {
  const size = Math.max(11, Math.min(19, Math.floor(820 / Math.max(1, String(doc.title).length))))
  const half = Math.min(250, (String(doc.title).length * size * 0.52) / 2)
  return placedQuote(n, doc, doc.title, [297 - half, 121 - size, 297 + half, 125])
}

/** The stand-in's page words, in the page's own language. */
function pageWords(doc) {
  return doc.language === 'ar'
    ? { declaration: 'تصريح', signature: 'توقيع', whatsapp: 'يمكن التواصل معنا أيضاً عبر واتساب: 050-0000000', fax: 'فاكس: 02-0000000' }
    : { declaration: 'הצהרה', signature: 'חתימה', whatsapp: 'ניתן לפנות אלינו גם בוואטסאפ: 050-0000000', fax: 'פקס: 02-0000000' }
}

function signatureQuote(n, doc) {
  return placedQuote(n, doc, pageWords(doc).signature, [478, 766, 512, 779])
}

function answerDocument(state, text) {
  const codes = namedFormCodes(text)
  if (codes.length > 2) {
    return { kind: 'clarify', question_he: 'אפשר לשאול על טופס אחד או שניים בכל פעם. על איזה טופס לענות?', options: codes.slice(0, 3).map(code => ({ label_he: `טופס ${code}`, patch: { message: text.replace(/טופס[^.?]*$/, `טופס ${code}?`) } })) }
  }
  const found = codes.map(code => ({ code, ...formCopies(state, code) }))
  const missing = found.find(entry => !entry.main)
  if (missing) {
    const near = state.documents.filter(doc => String(doc.form_code).startsWith(missing.code.slice(0, 2))).slice(0, 3)
    return {
      kind: 'clarify',
      question_he: near.length ? `לא מצאנו בספרייה טופס "${missing.code}". התכוונתם לאחד מאלה?` : `לא מצאנו בספרייה טופס "${missing.code}". כתבו את מספר הטופס או את שמו, או בחרו אותו בספרייה.`,
      options: near.map(doc => ({ label_he: `טופס ${doc.form_code} · ${doc.title}`, patch: { message: text.replace(missing.code, String(doc.form_code)) }, count: 1, document_ids: [doc.id] })),
    }
  }

  const docs = found.map(entry => entry.main)
  const currentVersionId = doc => (state.versions.get(doc.id) ?? []).find(version => version.is_current)?.id ?? null
  const documents = found.map(entry => ({
    id: entry.main.id,
    version_id: currentVersionId(entry.main),
    title: entry.main.title,
    form_code: entry.main.form_code,
    folder: entry.main.folder,
    format: entry.main.format,
    thumbnail_url: thumbnailFor(entry.main),
    truncated: (entry.main.page_count ?? 1) >= 4,
    other_versions: entry.others.map(doc => ({ id: doc.id, title: doc.title, folder: doc.folder, language: doc.language, format: doc.format })),
  }))
  const notes = []
  found.forEach((entry) => {
    if (entry.others.length) {
      const kinds = [...new Set(entry.others.map(versionKind))].join(', ')
      notes.push(entry.others.length === 1
        ? `לטופס ${entry.code} יש בספרייה גם גרסה נוספת (${kinds}); התשובה לפי הגרסה העיקרית.`
        : `לטופס ${entry.code} יש בספרייה עוד ${entry.others.length} גרסאות (${kinds}); התשובה לפי הגרסה העיקרית.`)
    }
    if ((entry.main.page_count ?? 1) >= 4) notes.push('קראנו רק את תחילת הטופס (כ־60%).')
  })

  let answer
  let quotes
  if (docs.length === 2) {
    const [first, second] = docs
    answer = `טופס ${first.form_code} הוא "${first.title}" [1], וטופס ${second.form_code} הוא "${second.title}" [2].\nבשניהם חותמים בסוף הטופס [3][4].`
    quotes = [titleQuote(1, first), titleQuote(2, second), signatureQuote(3, first), signatureQuote(4, second)]
  } else {
    const [doc] = docs
    const whatsapp = doc.health?.whatsapp === true
    const words = pageWords(doc)
    const contact = whatsapp ? words.whatsapp : words.fax
    answer = `טופס ${doc.form_code} הוא "${doc.title}" [1]. בסוף הטופס יש הצהרה למילוי [2], ואחריה מקום לחתימת המבקש [3].\n${whatsapp ? 'אפשר לפנות גם בוואטסאפ [4].' : 'אפשר להגיש אותו גם בפקס [4].'}`
    quotes = [
      titleQuote(1, doc),
      placedQuote(2, doc, words.declaration, [485, 700, 527, 716]),
      signatureQuote(3, doc),
      placedQuote(4, doc, contact, [535 - contact.length * 5.2, 783, 537, 796]),
    ]
  }
  // A summary leans on more of the form, and one of its quotes is not there.
  const dropped = /(סכמו|סכם|תסכמו)/.test(text) ? 1 : 0
  if (dropped) notes.push('ציטוט אחד לא נמצא בטופס והוסר מהתשובה.')

  return {
    kind: 'document',
    answer_he: answer,
    document_ids: documents.map(doc => doc.id),
    documents,
    quotes,
    dropped_quotes: dropped,
    notes_he: notes,
    _read: found.map(entry => `טופס ${entry.code}`).join(' ו'),
    _quoteCount: quotes.length,
  }
}

function snippetFor(doc, phrase) {
  if (/פקס/.test(phrase)) {
    const text = `אפשר לשלוח את הטופס בדואר, בפקס 02-6709${String(doc.form_code).padStart(3, '0').slice(-3)} או בתיבת השירות של הסניף.`
    const start = text.indexOf('בפקס')
    return { text, highlights: [[start, start + 4]] }
  }
  if (/מוסד|ביטוח לאומי/.test(phrase)) {
    const text = 'יש להגיש את הטופס למוסד לביטוח לאומי, בסניף הקרוב למקום מגוריכם.'
    const start = text.indexOf('למוסד לביטוח לאומי')
    return { text, highlights: [[start, start + 'למוסד לביטוח לאומי'.length]] }
  }
  const start = doc.title.indexOf(phrase)
  return start >= 0 ? { text: doc.title, highlights: [[start, start + phrase.length]] } : { text: doc.title, highlights: [] }
}

function matchesCondition(doc, condition, languages = ['he', 'ar']) {
  if (!condition) return true
  if (condition.not) return !matchesCondition(doc, condition.not, languages)
  if (condition.phrase) return termLanguages(doc, condition, languages).length > 0
  return true
}

function queryLanguages(query = {}) {
  if (Array.isArray(query.languages) && query.languages.length) return query.languages
  return query.filters?.language ? [query.filters.language] : ['he', 'ar']
}

/** The Query DSL over the stand-in library, as the API runs it: code only. */
function evaluateQuery(state, query = {}, scopeDocs = state.documents) {
  const all = Array.isArray(query.all) ? query.all : []
  const any = Array.isArray(query.any) ? query.any : []
  const filters = query.filters ?? {}
  const languages = queryLanguages(query)
  return scopeDocs.filter((doc) => {
    if (!all.every(condition => matchesCondition(doc, condition, languages))) return false
    if (any.length && !any.some(condition => matchesCondition(doc, condition, languages))) return false
    if (filters.folders?.length && !filters.folders.includes(doc.folder)) return false
    return true
  })
}

/** Which language each found form matched in, and the split, when the question asks in both. */
function languageSplit(query, matches) {
  const terms = (query.all ?? []).filter(condition => condition.phrase)
  const bilingual = [...(query.all ?? []), ...(query.any ?? [])].some(term => (term.not ?? term)?.equivalents?.length)
  if (!bilingual) return null
  const languages = queryLanguages(query)
  const perDoc = new Map(matches.map(doc => [doc.id, [...new Set(terms.flatMap(term => termLanguages(doc, term, languages)))]]))
  // As C's API: each form once, in Hebrew only, in Arabic only, or in both (adding up to the count)
  const lists = [...perDoc.values()]
  const both = lists.filter(list => list.includes('he') && list.includes('ar')).length
  const he = lists.filter(list => list.includes('he') && !list.includes('ar')).length
  const ar = lists.filter(list => list.includes('ar') && !list.includes('he')).length
  const total = matches.length.toLocaleString('he-IL')
  const narrowed = languages.length === 1
  const parts = [`${he.toLocaleString('he-IL')} בעברית`, `${ar.toLocaleString('he-IL')} בערבית`, both ? `${both.toLocaleString('he-IL')} בשתי השפות` : null].filter(Boolean)
  return {
    by_language: { he, ar, both },
    languages_he: narrowed ? `${total} טפסים ${languages[0] === 'ar' ? 'בערבית' : 'בעברית'}` : `${total} טפסים: ${parts.join(' · ')}`,
    perDoc,
  }
}

function queryLabel(query = {}) {
  const parts = (query.all ?? []).map(condition => (condition.not ? `לא מזכירים "${condition.not.phrase}"` : `מזכירים "${condition.phrase}"`))
  return parts.join(' ו') || 'בספרייה'
}

function questionResult(state, rawQuery, scopeDocs, arabicFor = null) {
  // Both languages by default: each term with its Arabic wording, counted afresh after an edit
  const query = recountEquivalents(withEquivalents(rawQuery, scopeDocs, arabicFor), scopeDocs)
  const matches = evaluateQuery(state, query, scopeDocs)
  const split = languageSplit(query, matches)
  const firstPhrase = (query.all ?? []).find(condition => condition.phrase)?.phrase ?? ''
  const label = queryLabel(query)
  return {
    kind: 'question',
    answer_he: matches.length
      ? `${matches.length.toLocaleString('he-IL')} מתוך ${scopeDocs.length.toLocaleString('he-IL')} טפסים ${label}.`
      : `אף טופס לא ${label}.`,
    interpretation_he: `טפסים ש${label}`,
    count: matches.length,
    total: scopeDocs.length,
    document_ids: matches.map(doc => doc.id),
    documents: matches.slice(0, 50).map(doc => ({
      id: doc.id,
      title: doc.title,
      form_code: doc.form_code,
      format: doc.format,
      folder: doc.folder,
      thumbnail_url: thumbnailFor(doc),
      match_count: 1 + (doc.form_code.length % 3),
      snippets: firstPhrase ? [snippetFor(doc, firstPhrase)] : [],
      ...(split ? { languages: split.perDoc.get(doc.id) ?? [] } : {}),
    })),
    query,
    ...(split ? { by_language: split.by_language, languages_he: split.languages_he } : {}),
    check: firstPhrase ? { kind: 'query', params: { query }, label_he: label } : null,
  }
}

function variantsResult(state, scopeDocs) {
  const hash = doc => [...doc.id].reduce((total, char) => total + char.charCodeAt(0), 0)
  const variants = ID_WORDINGS.map((phrase, index) => {
    const docs = scopeDocs.filter(doc => (hash(doc) + index * 7) % (index + 2) !== 0)
    return { phrase, occurrences: docs.length * (2 + index), documents: docs.length, document_ids: docs.map(doc => doc.id) }
  })
  const counts = new Map()
  variants.forEach(variant => variant.document_ids.forEach(id => counts.set(id, (counts.get(id) ?? 0) + 1)))
  const mixed = scopeDocs.filter(doc => (counts.get(doc.id) ?? 0) >= 2)
  const any = scopeDocs.filter(doc => (counts.get(doc.id) ?? 0) >= 1)
  return {
    kind: 'question',
    answer_he: `"מספר זהות" כתוב ב-${ID_WORDINGS.length} ניסוחים; ${mixed.length.toLocaleString('he-IL')} טפסים משתמשים ביותר מניסוח אחד.`,
    interpretation_he: 'כל הניסוחים של "מספר זהות" בטפסים',
    count: any.length,
    total: scopeDocs.length,
    document_ids: any.map(doc => doc.id),
    documents: any.slice(0, 50).map(doc => ({ id: doc.id, title: doc.title, form_code: doc.form_code, format: doc.format, folder: doc.folder, thumbnail_url: thumbnailFor(doc), match_count: counts.get(doc.id), snippets: [] })),
    variants,
    docs_with_2plus: { count: mixed.length, document_ids: mixed.map(doc => doc.id) },
    query: { variants_of: ID_WORDINGS, all: [], any: [], filters: {} },
    check: { kind: 'query', params: { query: { variants_of: ID_WORDINGS } }, label_he: 'כמה ניסוחים למספר זהות' },
  }
}

/** "כמה טפסים יש בכל תיקייה?": every form counted, by folder, the largest first (as the API answers it). */
function groupsResult(state, scopeDocs) {
  const byFolder = new Map()
  scopeDocs.forEach((doc) => {
    const key = doc.folder ?? null
    if (!byFolder.has(key)) byFolder.set(key, [])
    byFolder.get(key).push(doc)
  })
  const groups = [...byFolder.entries()]
    .map(([folder, docs]) => ({ folder, label_he: folder ? folder.split('/').pop() : 'בלי תיקייה', count: docs.length, document_ids: docs.map(doc => doc.id) }))
    .sort((a, b) => b.count - a.count || a.label_he.localeCompare(b.label_he, 'he'))
  return {
    kind: 'question',
    answer_he: `${scopeDocs.length.toLocaleString('he-IL')} טפסים ב־${groups.length} תיקיות: ${groups.map(group => `${group.label_he} ${group.count}`).join(' · ')}.`,
    interpretation_he: 'מספר הטפסים בכל תיקייה',
    count: scopeDocs.length,
    total: scopeDocs.length,
    document_ids: scopeDocs.map(doc => doc.id),
    documents: scopeDocs.slice(0, 50).map(doc => ({ id: doc.id, title: doc.title, form_code: doc.form_code, format: doc.format, folder: doc.folder, thumbnail_url: thumbnailFor(doc), match_count: 0, snippets: [] })),
    groups,
    query: null,
    check: null,
  }
}

function answerQuestion(state, text, scopeDocs) {
  // A count by folder and nothing else: a request with conditions is answered as a question.
  if (/^כמה טפסים (יש )?(בכל|לפי) (ה)?תיקי(יה|ות)\??$/.test(text.trim())) return groupsResult(state, scopeDocs)
  if (/ניסוח/.test(text) && /זהות/.test(text)) return variantsResult(state, scopeDocs)

  if (/תאריך הגרסה הכי ישן|הגרסה הישנה ביותר/.test(text)) {
    const oldest = [...scopeDocs].sort((a, b) => versionYear(a) - versionYear(b)).slice(0, 5)
    return {
      kind: 'question',
      answer_he: oldest.length ? `תאריך הגרסה הישן ביותר הוא ${oldest[0].version_label}, בטופס ${oldest[0].form_code}.` : 'לא מצאנו תאריכי גרסה.',
      count: oldest.length,
      total: scopeDocs.length,
      document_ids: oldest.map(doc => doc.id),
      documents: oldest.map(doc => ({ id: doc.id, title: doc.title, form_code: doc.form_code, format: doc.format, folder: doc.folder, thumbnail_url: thumbnailFor(doc), match_count: 1, snippets: [{ text: `תאריך גרסה: ${doc.version_label}`, highlights: [[12, 12 + String(doc.version_label).length]] }] })),
      query: null,
      check: null,
    }
  }

  const quoted = text.match(/['"״׳]([^'"״׳]{2,})['"״׳]/)?.[1]
  // "פקס ולא וואטסאפ" is read as the API reads it: «פקס», and not «וואטסאפ».
  const withoutWhatsapp = /(ולא|בלי)\s+(מזכירים\s+)?וואטסאפ/.test(text)
  const phrase = quoted ?? (/פקס/.test(text) ? (withoutWhatsapp ? 'פקס' : 'בפקס') : (/וואטסאפ/.test(text) ? 'וואטסאפ' : (/לוגו/.test(text) ? 'לוגו' : (/שם הישן|מוסד/.test(text) ? 'המוסד לביטוח לאומי' : ''))))
  if (!phrase) {
    return { kind: 'clarify', question_he: 'על מה לחפש? כתבו את המילה במירכאות.', options: [{ label_he: 'אילו טפסים עדיין מציעים לשלוח בפקס?' }, { label_he: 'אילו טפסים עדיין עם הלוגו הישן?' }] }
  }
  const all = [{ phrase, morphology: 'he_prefixes' }]
  if (withoutWhatsapp) all.push({ not: { phrase: 'וואטסאפ', morphology: 'he_prefixes' } })
  return questionResult(state, { all, any: [], filters: {} }, scopeDocs)
}

function clarifyPhone(state, scopeDocs) {
  const fax = scopeDocs.filter(doc => doc.health?.fax === true)
  const call = scopeDocs.filter(doc => doc.health?.whatsapp !== true).slice(0, Math.round(scopeDocs.length * 0.23))
  return {
    kind: 'clarify',
    question_he: 'איזה מספר לעדכן, ובמה להחליף אותו?',
    options: [
      { label_he: '04-8812345 (מוקד)', patch: { message: 'החליפו את 04-8812345 במספר 08-6060606' }, count: call.length, document_ids: call.map(doc => doc.id) },
      { label_he: 'מספרי הפקס', patch: { message: 'הסירו את "בפקס" מהוראות המשלוח' }, count: fax.length, document_ids: fax.map(doc => doc.id) },
    ],
  }
}

/** As the API answers it: an import offered for up to two named forms, or the selection (up to 20), or how. */
function createFormAnswer(state, text, scope) {
  const named = namedFormCodes(text).slice(0, 2).map(code => formCopies(state, code).main).filter(Boolean)
  if (named.length) {
    return {
      kind: 'unsupported',
      reason: 'create_form',
      message_he: named.length === 1
        ? `כן. אפשר לייבא את טופס ${named[0].form_code} ל-Formy כטופס מקוון: הוא נקרא ונבנה כטיוטה, שאפשר לערוך ולפרסם.`
        : `כן. אפשר לייבא את טפסים ${named.map(doc => doc.form_code).join(' ו-')} ל-Formy כטפסים מקוונים: כל אחד נקרא ונבנה כטיוטה, שאפשר לערוך ולפרסם.`,
      parts: [],
      alternatives: named.map(doc => ({ kind: 'import_form', label_he: `ייבוא טופס ${doc.form_code} כטופס מקוון`, message: null, document_ids: [doc.id] })),
    }
  }
  const selected = scope?.document_ids ?? []
  if (selected.length && selected.length <= 20) {
    return {
      kind: 'unsupported',
      reason: 'create_form',
      message_he: `כן. אפשר לייבא את ${selected.length} הטפסים שנבחרו ל-Formy כטפסים מקוונים: כל אחד נקרא ונבנה כטיוטה, שאפשר לערוך ולפרסם.`,
      parts: [],
      alternatives: [{ kind: 'import_form', label_he: `ייבוא ${selected.length} הטפסים שנבחרו כטפסים מקוונים`, message: null, document_ids: selected }],
    }
  }
  return {
    kind: 'unsupported',
    reason: 'create_form',
    message_he: 'כן. Formy בונה טפסים מקוונים מטפסים קיימים: בחרו בספרייה עד 20 טפסים ובקשו שוב, או השתמשו ב"ייבוא מסמכים" בדף הראשי.',
    parts: [],
    alternatives: [],
  }
}

let nextCompletionId = 9100

/** The import's start: its progress comes from the bulk import's status, which the stand-in does not serve. */
function importForm(state, id) {
  const doc = documentOrFail(state, id)
  if (safeLocalStorageFail('import-limit')) {
    throw Object.assign(makeError(403, 'You have used all AI generations for this month.'), {
      data: { type: 'plan_limit', code: 'ai_generations', feature: 'ai_generations', limit: 50, current: 50, target_plan: 'pro', message: 'You have used all AI generations for this month.' },
    })
  }
  if (safeLocalStorageFail('import-unreadable') && String(doc.form_code).endsWith('7')) throw makeError(422, 'אי אפשר לקרוא את הקובץ של הטופס הזה כדי לבנות ממנו טופס מקוון.')
  nextCompletionId += 1
  return { completion_id: nextCompletionId, file_name: doc.original_filename ?? `${doc.form_code}.pdf`, status: 'pending', message: 'הטופס נקרא ונבנה כטופס מקוון בטיוטה. זה לוקח כדקה.' }
}

// `formy:studio-mock-stall` = '1': the model did not answer in time, as C's API says it
// (`retryAsWas`): one line, and «ניסיון נוסף» sending the same request again.
function mockStall() {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-stall') === '1'
  } catch {
    return false
  }
}

function finalAnswer(state, conversation, text, scope) {
  const scopeDocs = scope?.document_ids?.length ? docsByIds(state, scope.document_ids) : applyDocumentFilter(state.documents, { ...(scope?.filter ?? {}), _state: state })
  if (mockStall()) {
    const message = 'לא הספקנו להבין את הבקשה הפעם. אפשר לשלוח אותה שוב כמו שהיא.'
    return { kind: 'clarify', question_he: message, options: [{ label_he: 'ניסיון נוסף', patch: { message: text } }] }
  }
  const kind = classifyChat(text)
  if (kind === 'document') return answerDocument(state, text)
  if (kind === 'create_form') return createFormAnswer(state, text, scope)
  if (kind === 'question') return answerQuestion(state, text, scopeDocs)
  if (kind === 'unsupported') {
    return {
      kind: 'unsupported',
      message_he: 'את זה אי אפשר לעשות כאן אוטומטית.',
      parts: unsupportedParts(text).map(part => ({ text_he: part.text_he, reason_he: part.reason_he })),
      alternatives: [
        { kind: 'download_docx', label_he: 'הורדה כ-Word לעריכה ידנית' },
        { kind: 'mark_manual', label_he: 'לסמן את המסמכים לטיפול ידני' },
      ],
    }
  }
  if (kind === 'clarify') {
    if (/טלפון/.test(text)) return clarifyPhone(state, scopeDocs)
    return {
      kind: 'clarify',
      question_he: 'לא הצלחנו להבין את הבקשה. אפשר לנסח אותה אחרת?',
      options: [
        { label_he: 'אילו טפסים עדיין מציעים לשלוח בפקס?' },
        { label_he: 'שנו את "המוסד לביטוח לאומי" ל"הביטוח הלאומי"' },
      ],
    }
  }
  return {
    kind: 'change',
    assumptions_he: ['השינוי חל על כל צורות הכתיבה של הטקסט, בכל הטפסים שבהם הוא מופיע.'],
    _instruction: text,
    _scope: scope ?? null,
  }
}

function turnSteps(kind, elapsed, scopeCount, found, final = {}) {
  let labels
  if (kind === 'document') {
    const done = elapsed >= 3 * thinkStepMs()
    labels = [
      ['find_form', 'מחפשים את הטופס בספרייה…'],
      ['read', `קוראים את ${final._read ?? 'הטופס'}`],
      ['quotes', done ? `${final._quoteCount ?? 0} ציטוטים נבדקו מול הטופס` : 'בודקים כל ציטוט מול הטופס…'],
    ]
  } else {
    labels = kind === 'change'
      ? [['understand', 'מבינים את הבקשה'], ['search', `מחפשים ב־${scopeCount.toLocaleString('he-IL')} טפסים…`], ['plan', 'בודקים את המתווה']]
      : [['understand', 'מבינים את הבקשה'], ['search', found === null ? `מחפשים ב־${scopeCount.toLocaleString('he-IL')} טפסים…` : `מחפשים ב־${scopeCount.toLocaleString('he-IL')} טפסים… נמצאו ${found.toLocaleString('he-IL')}`]]
  }
  const active = Math.min(labels.length - 1, Math.floor(elapsed / thinkStepMs()))
  return labels.map(([key, label], index) => ({ key, label_he: label, status: index < active ? 'done' : (index === active ? 'active' : 'pending') }))
}

function messageText(final) {
  return final.answer_he ?? final.question_he ?? final.message_he ?? (final.kind === 'change' ? 'בונים מתווה' : '')
}

function settleTurn(state, turn) {
  if (turn.status !== 'running') return
  const elapsed = Date.now() - turn._startedAt
  const kind = turn._final.kind
  const span = (kind === 'change' || kind === 'document' ? 3 : 2) * thinkStepMs()
  const found = kind === 'question' ? turn._final.count ?? null : null
  if (elapsed < span) {
    turn.steps = turnSteps(kind, elapsed, turn._scopeCount, elapsed >= thinkStepMs() ? found : null, turn._final)
    return
  }
  const final = { ...turn._final }
  const conversation = state.conversations.find(entry => entry.id === turn.conversation_id)
  if (final.kind === 'change') {
    const created = createRun(state, { instruction: final._instruction, ...(final._scope ?? {}) })
    final.run = created.run
    conversation.run_ids = [...(conversation.run_ids ?? []), created.run.id]
  }
  const steps = turnSteps(kind, span, turn._scopeCount, found, final).map(step => ({ ...step, status: 'done' }))
  delete final._instruction
  delete final._scope
  delete final._read
  delete final._quoteCount
  const message = { id: uid('msg', `${turn.id}:a`), role: 'assistant', created_at: nowIso(), text_he: messageText(final), ...final }
  conversation.messages.push(message)
  conversation.last_kind = final.kind
  conversation.updated_at = nowIso()
  turn.status = 'done'
  turn.steps = steps
  turn.result = message
}

function publicTurn(turn) {
  return { id: turn.id, conversation_id: turn.conversation_id, status: turn.status, steps: turn.steps, result: turn.result ?? null, error_he: turn.error_he ?? null }
}

function turnOrFail(state, id) {
  const turn = state.turns?.get(id)
  if (!turn) notFound('הבקשה לא נמצאה')
  settleTurn(state, turn)
  return turn
}

function cancelTurn(state, id) {
  const turn = turnOrFail(state, id)
  if (turn.status === 'running') {
    turn.status = 'cancelled'
    turn.steps = turn.steps.map(step => (step.status === 'active' ? { ...step, status: 'pending' } : step))
  }
  return { turn: publicTurn(turn) }
}

function conversationOrFail(state, id) {
  const conversation = state.conversations.find(entry => entry.id === id)
  if (!conversation) notFound('השיחה לא נמצאה')
  state.turns?.forEach(turn => turn.conversation_id === id && settleTurn(state, turn))
  return conversation
}

function publicMessage(message) {
  return Object.fromEntries(Object.entries(message).filter(([key]) => !key.startsWith('_')))
}

function publicConversation(state, conversation) {
  return {
    id: conversation.id,
    title_he: conversation.title_he,
    created_at: conversation.created_at,
    updated_at: conversation.updated_at,
    last_kind: conversation.last_kind ?? null,
    run_ids: conversation.run_ids ?? [],
    messages: conversation.messages.map(publicMessage),
  }
}

function chatSend(state, body = {}) {
  const text = String(body.message ?? '').trim()
  if (!text) throw makeError(422, 'כתבו מה תרצו לעשות.')
  let conversation = body.conversation_id ? state.conversations.find(entry => entry.id === body.conversation_id) : null
  if (!conversation) {
    conversation = { id: uid('conv', `${state.workspaceId}:${text}:${Date.now()}`), title_he: text, created_at: nowIso(), updated_at: nowIso(), messages: [], run_ids: [], last_kind: null }
    state.conversations.unshift(conversation)
  }
  const userMessage = { id: uid('msg', `${text}:u:${Date.now()}`), role: 'user', text, created_at: nowIso(), author: { id: 1, name: 'דנה כהן' } }
  conversation.messages.push(userMessage)
  conversation.updated_at = nowIso()
  const final = finalAnswer(state, conversation, text, body.scope)
  const scopeCount = body.scope?.document_ids?.length ?? state.documents.length
  state.turns = state.turns ?? new Map()
  const turn = {
    id: uid('turn', `${text}:${Date.now()}`),
    conversation_id: conversation.id,
    status: 'running',
    steps: turnSteps(final.kind, 0, scopeCount, null),
    result: null,
    _final: final,
    _text: text,
    _startedAt: Date.now(),
    _scopeCount: scopeCount,
  }
  state.turns.set(turn.id, turn)
  return { conversation_id: conversation.id, user_message: userMessage, turn: publicTurn(turn) }
}

function runQuery(state, body = {}) {
  const scopeDocs = body.scope?.document_ids?.length ? docsByIds(state, body.scope.document_ids) : applyDocumentFilter(state.documents, { ...(body.scope?.filter ?? {}), _state: state })
  if (Array.isArray(body.query?.variants_of)) return variantsResult(state, scopeDocs)
  // As the API: an edited reading gets Arabic only for the phrases changed or added (`arabic_for`, up to 8)
  const arabicFor = Array.isArray(body.arabic_for) ? body.arabic_for.slice(0, 8).map(String) : []
  return questionResult(state, body.query ?? {}, scopeDocs, arabicFor)
}

function chatList(state, query = {}) {
  state.turns?.forEach(turn => settleTurn(state, turn))
  const rows = state.conversations.map(conversation => ({
    id: conversation.id,
    title_he: conversation.title_he,
    created_at: conversation.created_at,
    updated_at: conversation.updated_at,
    last_kind: conversation.last_kind ?? null,
    run_ids: conversation.run_ids ?? [],
  }))
  return paginate(rows, query, 20)
}

async function route(method, state, parts, body, query) {
  const [resource, id, third, fourth, fifth] = parts
  if (resource === 'access' && method === 'GET') {
    if (safeLocalStorageFail('access-denied')) throw makeError(403, 'This action is unauthorized.')
    return { enabled: true }
  }

  // The stand-in has no engine to wake: always ready, as with no power switch.
  if (resource === 'wake' && method === 'POST') return { power: { managed: false, state: 'ready' } }

  if (resource === 'documents') {
    if (method === 'GET' && !id) return listDocuments(state, query)
    if (method === 'POST' && !id) return uploadDocuments(state, body)
    if (method === 'GET' && id && !third) return getDocument(state, id)
    if (method === 'DELETE' && id && !third) return removeDocument(state, id)
    if (method === 'POST' && id && third === 'rollback') return rollbackDocument(state, id, body)
    if (method === 'POST' && id && third === 'import-form') return importForm(state, id)
    if (method === 'GET' && id && third === 'versions' && fifth === 'pages') return getPages(state, id, fourth)
    if (method === 'GET' && id && third === 'versions' && fifth === 'download') {
      documentOrFail(state, id)
      // A file name, as the API sends one, so the stand-in's download starts as a real one does
      return { url: dataUrl(`Download placeholder for ${id}/${fourth}`), file_name: `טופס-${id}-גרסה-${fourth}.txt` }
    }
  }

  if (resource === 'runs') {
    if (method === 'GET' && !id) return listRuns(state, query)
    if (method === 'POST' && !id) return createRun(state, body)
    if (method === 'GET' && id && !third) return { run: publicRun(runOrFail(state, id)) }
    if (method === 'GET' && id && third === 'progress') return progressRun(state, id)
    if (method === 'GET' && id && third === 'items') return listItems(state, id, query)
    if (method === 'GET' && id && third === 'occurrences') return listOccurrences(state, id, query)
    if (method === 'PATCH' && id && third === 'plan') return updatePlan(state, id, body)
    if (method === 'POST' && id && third === 'preview') return previewRun(state, id, body)
    if (method === 'POST' && id && third === 'start') return startRun(state, id, body)
    if (method === 'POST' && id && third === 'cancel') return cancelRun(state, id)
    if (method === 'POST' && id && third === 'approve-green') return approveGreen(state, id)
    if (method === 'POST' && id && third === 'rollback') return rollbackRun(state, id)
    if (method === 'POST' && id && third === 'retry-failed') return retryFailed(state, id)
    if (method === 'POST' && id && third === 'items' && fifth === 'approve') return updateItemDecision(state, id, fourth, 'approved')
    if (method === 'POST' && id && third === 'items' && fifth === 'reject') return updateItemDecision(state, id, fourth, 'rejected')
  }

  if (resource === 'exports') {
    if (method === 'POST' && id === 'list') return createListExport(state, body)
    if (method === 'POST' && !id) return createExport(state, body)
    if (method === 'GET' && id) return getExport(state, id)
  }

  if (resource === 'chat') {
    if (method === 'POST' && !id) return chatSend(state, body)
    if (method === 'GET' && !id) return chatList(state, query)
    if (method === 'GET' && id === 'turns' && third) return { turn: publicTurn(turnOrFail(state, third)) }
    if (method === 'POST' && id === 'turns' && third && fourth === 'cancel') return cancelTurn(state, third)
    if (method === 'GET' && id) return { conversation: publicConversation(state, conversationOrFail(state, id)) }
  }

  if (resource === 'query' && method === 'POST') return runQuery(state, body)

  if (resource === 'checks') {
    if (method === 'GET' && !id) return { status: 'ready', checks: state.checks.map(check => publicCheck(state, check)) }
    if (method === 'POST' && !id) return createCheck(state, body)
    if (method === 'DELETE' && id) return removeCheck(state, id)
  }

  // The demo workspace's own examples, as `studio:profile` sets them; a workspace without gets the API's generic four.
  if (resource === 'examples' && method === 'GET') {
    return {
      source: 'workspace',
      examples: [
        { text_he: 'באילו ניסוחים מופיע "מספר זהות"?' },
        { text_he: 'אילו טפסים מזכירים פקס ולא וואטסאפ?' },
        { text_he: 'אילו טפסים עדיין כתוב בהם "המוסד לביטוח לאומי"?' },
        { text_he: 'סכמו לי את טופס 8003' },
      ],
    }
  }
  if (resource === 'templates') {
    // A new organisation (the empty switch) has no template yet.
    state.templates = state.templates ?? (mockEmptyLibrary() ? [] : seedTemplates(templates().data))
    return routeTemplates(state, method, parts, body)
  }
  if (resource === 'generate' && method === 'POST') {
    // `formy:studio-mock-generate-slow` = '1': a turn that takes 60 s, past the 32 s after which «ביטול» shows
    if (mockFlag('formy:studio-mock-generate-slow')) return new Promise(resolve => setTimeout(() => resolve(generateTurn(state, body)), 60000))
    return generateTurn(state, body)
  }
  if (resource === 'generated' && method === 'POST' && third === 'save') return saveGenerated(state, id)

  notFound('נתיב הסטודיו לא קיים')
}

export async function handleStudioRequest(method, path, { body, query } = {}) {
  const upperMethod = String(method ?? 'GET').toUpperCase()
  if (safeLocalStorageFail(path)) throw makeError(500, 'Server Error')
  const { workspaceId, parts } = parsePath(path)
  const state = ensureWorkspace(workspaceId)
  const isUpload = upperMethod === 'POST' && parts[0] === 'documents' && parts.length === 1
  await wait(isUpload ? 800 : pseudoLatency(upperMethod, path))
  const result = await route(upperMethod, state, parts, body, query ?? {})
  // As over the network: a copy, never the stand-in's own objects. A response that
  // shared them let a later change land in the client's cache unseen, and a plan
  // switch turned off came back on once its save returned.
  return result === null || result === undefined ? result : JSON.parse(JSON.stringify(result))
}
