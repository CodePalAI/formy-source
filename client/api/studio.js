import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

/**
 * Formy Document Studio (סטודיו מסמכים) — every call the studio makes.
 *
 * The studio manages a library of printable documents (PDF, DOC, DOCX): it
 * reads them, compiles a free-text request into a plan, applies the plan in
 * the background and keeps every version. Paths follow the studio contract;
 * the shapes the UI reads are normalized in `~/lib/studio/normalize`.
 *
 * Each call is written out in full (`apiService.get(\`/studio/...\`)`) so the
 * MCP coverage inventory can read it. In development only, a plugin answers
 * these paths from an in-memory stand-in (see `plugins/studio-dev-mock.client.js`).
 */

/** Drops empty filter values so the query string only says what was chosen. */
export function compactQuery(query = {}) {
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  )
}

/** One upload batch: `files[]` with, by index, each file's folder in `paths[]`. */
function uploadBody(entries) {
  const body = new FormData()
  entries.forEach(({ file, path }) => {
    body.append('files[]', file)
    body.append('paths[]', path || '')
  })
  return body
}

/** How long a new-form turn may take before it is given up; it usually takes 20 to 30 seconds. */
export const GENERATE_TURN_TIMEOUT_MS = 90000

/** How long one look at a new form's state may take, while a turn on it is waited for. */
export const GENERATE_STATUS_TIMEOUT_MS = 15000

/**
 * A request given up after `ms`, which the caller can also cancel with
 * `options.signal`. ofetch drops its own `timeout` whenever a signal is passed,
 * so the limit lives on a signal of our own that either one aborts: a time-out
 * then fails like a dropped connection (no status), a cancel like a cancel.
 */
function within(ms, options, request) {
  const { signal: outer, ...rest } = options
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, ms)
  if (outer?.aborted) abort()
  else outer?.addEventListener('abort', abort, { once: true })

  return request({ retry: 0, ...rest, signal: controller.signal })
    .finally(() => {
      clearTimeout(timer)
      outer?.removeEventListener('abort', abort)
    })
}

function postWithin(url, body, ms, options = {}) {
  return within(ms, options, requestOptions => apiService.post(url, body, requestOptions))
}

export const studioApi = rejectingThrows({
  /**
   * Whether this workspace may use the studio: `{ enabled: boolean }`. The
   * one gate for the menu entry and the pages; the API enforces the same rule
   * on every other studio route. `{ enabled: false, reason: 'paused' }` while
   * the power switch keeps the studio closed.
   */
  access: (workspaceId, options = {}) => apiService.get(`/studio/${pathSegment(workspaceId)}/access`, options),

  /**
   * The studio was opened: wakes its engine when the power switch let it
   * sleep. `{ power: { managed, state } }`, state `ready`, `starting` or
   * `asleep`; asked again by the shell while it starts, so never replayed here.
   */
  wake: (workspaceId, options = {}) => apiService.post(`/studio/${pathSegment(workspaceId)}/wake`, null, { retry: 0, ...options }),

  documents: {
    /**
     * A library form read and built as an online form (a draft): 202
     * `{ completion_id, file_name, status, message }`, its progress then from the
     * bulk import's status. 403 `plan_limit` or 424 `ai_unavailable` refuse the
     * person, 422 the one form. Never retried on its own: each is a metered read.
     */
    importForm: (workspaceId, documentId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/import-form`, null, { retry: 0 }),

    list: (workspaceId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/documents`, { query: compactQuery(query), ...options }),

    /**
     * Every document in one compact answer, for the library map:
     * `{ documents, check_bits, total }`. An API without the index view
     * answers with an ordinary page instead.
     */
    index: (workspaceId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/documents`, { query: { view: 'index' }, ...options }),

    /** At most 20 files per request; the client batches. */
    upload: (workspaceId, entries) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/documents`, uploadBody(entries), { retry: 0 }),

    get: (workspaceId, documentId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}`, options),

    pages: (workspaceId, documentId, versionId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/versions/${pathSegment(versionId)}/pages`, options),

    /** Answers `{ url }`: the app authenticates with a header a plain link cannot carry. */
    download: (workspaceId, documentId, versionId) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/versions/${pathSegment(versionId)}/download`, {
        headers: { Accept: 'application/json' },
      }),

    rollback: (workspaceId, documentId, versionId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}/rollback`, { version_id: versionId }, { retry: 0 }),

    remove: (workspaceId, documentId) =>
      apiService.delete(`/studio/${pathSegment(workspaceId)}/documents/${pathSegment(documentId)}`, { retry: 0 }),
  },

  /**
   * The conversation that starts every request: a question is answered with
   * the documents that match, a change opens a plan, an unclear request is
   * asked about once, and what the studio cannot do is said plainly. A 404
   * means an API from before the chat; callers then create a run directly.
   */
  chat: {
    send: (workspaceId, body) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/chat`, body, { retry: 0 }),

    list: (workspaceId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/chat`, { query: compactQuery(query), ...options }),

    get: (workspaceId, conversationId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/chat/${pathSegment(conversationId)}`, options),

    /** A queued turn: `{ turn: { status, steps, result } }`, polled while it thinks. */
    turn: (workspaceId, turnId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/chat/turns/${pathSegment(turnId)}`, options),

    cancel: (workspaceId, turnId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/chat/turns/${pathSegment(turnId)}/cancel`, null, { retry: 0 }),
  },

  /**
   * Runs a question's reading again with an edit and no model call: the
   * interpretation chips. Answers like a question in the chat.
   */
  query: (workspaceId, body) =>
    apiService.post(`/studio/${pathSegment(workspaceId)}/query`, body, { retry: 0 }),

  /** Saved questions about the library, each with its count (the "בדיקות" strip). */
  checks: {
    list: (workspaceId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/checks`, options),

    /** `{ message_id }` pins a question from the chat; `{ kind, params, label_he }` defines one. */
    create: (workspaceId, body) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/checks`, body, { retry: 0 }),

    remove: (workspaceId, checkId) =>
      apiService.delete(`/studio/${pathSegment(workspaceId)}/checks/${pathSegment(checkId)}`, { retry: 0 }),
  },

  runs: {
    list: (workspaceId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/runs`, { query: compactQuery(query), ...options }),

    /** `{ instruction, document_ids? , filter? }` — at most one of the two scopes; neither means the whole library. */
    create: (workspaceId, payload) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs`, payload, { retry: 0 }),

    get: (workspaceId, runId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}`, options),

    progress: (workspaceId, runId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/progress`, options),

    items: (workspaceId, runId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/items`, { query: compactQuery(query), ...options }),

    occurrences: (workspaceId, runId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/occurrences`, { query: compactQuery(query), ...options }),

    updatePlan: (workspaceId, runId, changes) =>
      apiService.patch(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/plan`, changes, { retry: 0 }),

    preview: (workspaceId, runId, payload = {}) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/preview`, payload, { retry: 0 }),

    /**
     * `plan_hash` pins the run to the plan as reviewed; `answers` carries the
     * blocking questions' answers, defaults included, which the server
     * requires before it starts.
     */
    start: (workspaceId, runId, { notifyEmail = false, answers, planHash } = {}) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/start`, {
        notify_email: notifyEmail,
        ...(answers && Object.keys(answers).length ? { answers } : {}),
        ...(planHash ? { plan_hash: planHash } : {}),
      }, { retry: 0 }),

    cancel: (workspaceId, runId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/cancel`, null, { retry: 0 }),

    /** Runs every failed document again under the approved plan. */
    retryFailed: (workspaceId, runId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/retry-failed`, null, { retry: 0 }),

    approveItem: (workspaceId, runId, itemId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/items/${pathSegment(itemId)}/approve`, null, { retry: 0 }),

    rejectItem: (workspaceId, runId, itemId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/items/${pathSegment(itemId)}/reject`, null, { retry: 0 }),

    approveGreen: (workspaceId, runId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/approve-green`, null, { retry: 0 }),

    rollback: (workspaceId, runId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/runs/${pathSegment(runId)}/rollback`, null, { retry: 0 }),
  },

  exports: {
    /** `{ document_ids? , filter?, include: 'current'|'original', formats: ['pdf','docx'] }` */
    create: (workspaceId, payload) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/exports`, payload, { retry: 0 }),

    get: (workspaceId, exportId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/exports/${pathSegment(exportId)}`, options),
    /**
     * An answer's forms as one sheet (.xlsx): `{turn_id}`, or `{document_ids, query?, title_he?}`.
     * 201 `{url, expires_at, filename, count}`; 422 when empty or over 2,000 forms.
     */
    list: (workspaceId, payload) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/exports/list`, payload, { retry: 0 }),
  },

  /** The workspace's example questions: `{ examples: [{ text_he }], source: 'workspace' | 'default' }`. */
  examples: (workspaceId, options = {}) => apiService.get(`/studio/${pathSegment(workspaceId)}/examples`, options),

  /**
   * The organisation profile: `{ profile: { examples, protected_phrases, terms, has_logo, logo_alt_he },
   * defaults: { examples }, limits, can_edit }`, a list as null where the default applies. `update`
   * sends any of the three lists (an empty one goes back to the default); it is for the admins of a
   * workspace an enterprise contract covers (403 otherwise). The emblem is set by Formy's staff.
   */
  profile: {
    get: (workspaceId, options = {}) => apiService.get(`/studio/${pathSegment(workspaceId)}/profile`, options),
    update: (workspaceId, changes) => apiService.put(`/studio/${pathSegment(workspaceId)}/profile`, changes, { retry: 0 }),
  },

  /**
   * Who uploaded, downloaded, asked, approved and changed what, for the
   * workspace's admins when a contract includes an activity log (403
   * otherwise). Filters: `{ group, actor_id, from, to, page }`, dates as
   * `YYYY-MM-DD`. Answers `{ data, meta, groups, actors }`; a question is
   * shown as asked, never by its text. `exportCsv` is the same filtered trail
   * as a CSV, oldest first.
   */
  audit: {
    list: (workspaceId, query = {}, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/audit`, { query: compactQuery(query), ...options }),

    exportCsv: (workspaceId, query = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/audit/export`, {
        query: compactQuery(query), responseType: 'blob', cache: 'no-store', retry: 0,
      }),
  },

  templates: {
    list: (workspaceId, options = {}) => apiService.get(`/studio/${pathSegment(workspaceId)}/templates`, options),

    /** `{ template }` with its pages, the parts found (labelled) and the content region. */
    get: (workspaceId, templateId, options = {}) =>
      apiService.get(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}`, options),

    /** A Word file (DOC/DOCX ≤ 25 MB) as a new template: 202 `{ template }`, analysing; poll `get`. */
    uploadWord: (workspaceId, file, nameHe = '') => {
      const body = new FormData()
      body.append('file', file)
      if (nameHe) body.append('name_he', nameHe)
      return apiService.post(`/studio/${pathSegment(workspaceId)}/templates/word`, body, { retry: 0 })
    },

    /** `{ name_he?, content_region?: { page, box } | { part_id }, is_default?, …quick fields }` → `{ template }`. */
    update: (workspaceId, templateId, changes) =>
      apiService.patch(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}`, changes, { retry: 0 }),

    /** A sample form rendered in the template: `{ pages: [{ page, url }] }`. */
    test: (workspaceId, templateId, options = {}) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}/test`, {}, { retry: 0, ...options }),

    /** The quick builder's live preview: `{ pages: [{ page, url }] }`. */
    quickPreview: (workspaceId, fields, options = {}) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/quick/preview`, fields, { retry: 0, ...options }),

    /** `{ name_he, org_name_he?, logo_asset_id?, lines?, footer_he?, declaration_he? }` → 201 `{ template }`. */
    createQuick: (workspaceId, fields) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/quick`, fields, { retry: 0 }),

    /**
     * Headers from an existing file: a file (PDF, DOC/DOCX, PNG/JPG ≤ 15 MB) or a
     * library form (`documentId`, its current version), or another page of a
     * source already read (`sourceId`). Answers `{ source_id, name, kind,
     * page, page_count, page_url, width, height, header, footer }`, the bands
     * `{ y0, y1, confidence } | null`.
     */
    importAnalyze: (workspaceId, { file = null, documentId = null, sourceId = null, page = 1 } = {}, options = {}) => {
      if (file) {
        const body = new FormData()
        body.append('file', file)
        body.append('page', String(page))
        return apiService.post(`/studio/${pathSegment(workspaceId)}/templates/import/analyze`, body, { retry: 0, ...options })
      }
      const body = sourceId ? { source_id: sourceId, page } : { document_id: documentId, page }
      return apiService.post(`/studio/${pathSegment(workspaceId)}/templates/import/analyze`, body, { retry: 0, ...options })
    },

    /**
     * The bands as images: `{ source_id, page, header, footer }` → `{ header:
     * { asset_id, url, removed: [{ kind, box }] } | null, footer }`. The
     * source's own page number, form code and version date are taken out
     * unless `keepNumbers`.
     */
    importCrop: (workspaceId, { sourceId, page = 1, header = null, footer = null, keepNumbers = false }) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/import/crop`, {
        source_id: sourceId,
        page,
        header,
        footer,
        ...(keepNumbers ? { keep_numbers: true } : {}),
      }, { retry: 0 }),

    /** A template described in words: `{ text, fields }` → `{ fields: patch, summary_he }`. */
    quickDescribe: (workspaceId, text, fields, options = {}) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/quick/describe`, { text, fields }, { retry: 0, ...options }),

    /** A logo (PNG/JPG ≤ 2 MB): 201 `{ asset_id, url }`. */
    uploadAsset: (workspaceId, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/studio/${pathSegment(workspaceId)}/templates/assets`, body, { retry: 0 })
    },

    duplicate: (workspaceId, templateId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}/duplicate`, {}, { retry: 0 }),

    /** A new Word file for a Word template: 202 `{ template }`, analysed again. */
    replaceFile: (workspaceId, templateId, file) => {
      const body = new FormData()
      body.append('file', file)
      return apiService.post(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}/file`, body, { retry: 0 })
    },

    /** 204; 409 `{ message }` for the only template. */
    remove: (workspaceId, templateId) =>
      apiService.delete(`/studio/${pathSegment(workspaceId)}/templates/${pathSegment(templateId)}`, { retry: 0 }),
  },

  generate: {
    /**
     * `{ template_id, messages: [{ role, content }], generated_form_id?, turn_id,
     * base_revision? }`. Every message has its own `turn_id`, kept when it is
     * sent again, so the server applies it once (`replayed`); a follow-up names
     * the `revision` it was written against, and a form that moved on since is
     * refused with 409 and the form as it stands. A turn takes 20 to 30 seconds;
     * past 90 it is given up, and `options.signal` cancels it.
     */
    turn: (workspaceId, payload, options = {}) =>
      postWithin(`/studio/${pathSegment(workspaceId)}/generate`, payload, GENERATE_TURN_TIMEOUT_MS, options),

    /** The form as it stands (`status` is `generating` while a turn on it runs). */
    show: (workspaceId, generatedFormId, options = {}) =>
      within(GENERATE_STATUS_TIMEOUT_MS, options, requestOptions => apiService.get(`/studio/${pathSegment(workspaceId)}/generated/${pathSegment(generatedFormId)}`, requestOptions)),

    /** "ניסיון נוסף" on a form not laid out: its pages again, with no new request. `{ base_revision? }` */
    render: (workspaceId, generatedFormId, payload = {}, options = {}) =>
      postWithin(`/studio/${pathSegment(workspaceId)}/generated/${pathSegment(generatedFormId)}/render`, payload, GENERATE_TURN_TIMEOUT_MS, options),

    save: (workspaceId, generatedFormId) =>
      apiService.post(`/studio/${pathSegment(workspaceId)}/generated/${pathSegment(generatedFormId)}/save`, null, { retry: 0 }),
  },
})
