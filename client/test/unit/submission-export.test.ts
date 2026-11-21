import { describe, expect, it, vi } from 'vitest'

vi.mock('~/api/forms', () => ({ formsApi: {} }))
vi.mock('~/composables/usePdfExport', () => ({ usePdfExport: vi.fn() }))

import {
  availableExportFormats, buildExportPayload, createExportContext, defaultExportScope,
  exportFields, exportScopes, generatedExportDownload, hasVisibleExportColumns, normalizeExportError, parseExportResponse,
  canSplitByItem, itemRowGroups,
} from '~/lib/forms/submissionExport'

const form = {
  id: 3, slug: 'responses',
  properties: [
    { id: 'name', name: 'Name', type: 'text' },
    { id: 'email', name: 'Email', type: 'email' },
    { id: 'hidden', name: 'Hidden', type: 'text', hidden: true },
    { id: 'layout', type: 'nf-text' },
    { id: 'files', name: 'Uploads', type: 'files' },
  ],
  removed_properties: [{ id: 'old', name: 'Old question', type: 'text' }],
}

function context(overrides = {}) {
  return createExportContext({
    form, columns: { name: true, created_at: true, actions: true, signing_status: true },
    totalCount: 100, filteredCount: 13, selectedIds: [4, 7, 4],
    search: '  Ada  ', status: 'completed', ...overrides,
  })
}

function payload(scope, options = {}, source = context()) {
  return buildExportPayload(source, { scope, format: 'xlsx', ...options })
}

function response(content, mime, disposition = '') {
  return {
    ok: true, status: 200,
    headers: new Headers({ 'content-type': mime, 'content-disposition': disposition }),
    body: new Blob([content], { type: mime }),
  }
}

describe('submission export selection', () => {
  it('counts the real scope, deduplicates selected IDs, and prioritizes selected over filters', () => {
    expect(defaultExportScope(context())).toBe('selected')
    expect(exportScopes(context())).toEqual([
      { value: 'all', count: 100 }, { value: 'filtered', count: 13 }, { value: 'selected', count: 2 },
    ])
    expect(defaultExportScope(context({ selectedIds: [] }))).toBe('filtered')
    expect(defaultExportScope(context({ selectedIds: [], search: '', status: 'all' }))).toBe('all')
  })

  it('never mislabels a filtered count as the unfiltered total', () => {
    expect(exportScopes(context({ totalCount: null, filteredCount: 0 }))[0].count).toBeNull()
    expect(exportScopes(context({ totalCount: undefined }))[0].count).toBeNull()
    expect(() => payload('filtered', {}, context({ filteredCount: 0 }))).toThrow()
    expect(payload('all', {}, context({ totalCount: null })).format).toBe('xlsx')
  })

  it('all explicitly excludes filters and IDs, filtered spans pages, selected sends only IDs', () => {
    expect(payload('all')).not.toHaveProperty('submissionIds')
    expect(payload('all')).not.toHaveProperty('search')
    expect(payload('all')).not.toHaveProperty('status')
    expect(payload('filtered')).toMatchObject({ search: 'Ada', status: 'completed' })
    expect(payload('filtered')).not.toHaveProperty('submissionIds')
    expect(payload('selected')).toMatchObject({ submissionIds: [4, 7] })
    expect(payload('selected')).not.toHaveProperty('search')
    expect(payload('selected')).not.toHaveProperty('status')
  })

  it('defaults to all active answers rather than the few overview columns', () => {
    expect(payload('all').columns).toEqual({
      created_at: true, name: true, email: true, files: true, hidden: true, old: false,
    })
    expect(exportFields(form).map(field => field.id)).not.toContain('layout')
  })

  it('only offers and sends status metadata when partial submissions are enabled', () => {
    const regular = context({ form: { ...form, enable_partial_submissions: false } })
    expect(exportFields(regular.form).map(field => field.id)).not.toContain('status')
    expect(payload('all', {}, regular).columns).not.toHaveProperty('status')
    expect(payload('selected', { format: 'csv', columnMode: 'visible' }, {
      ...regular, columns: { name: true, status: true },
    }).columns).not.toHaveProperty('status')
    expect(payload('all', { columnMode: 'custom', customColumns: ['name', 'status'] }, regular).columns)
      .not.toHaveProperty('status')
    const partial = context({ form: { ...form, enable_partial_submissions: true } })
    expect(exportFields(partial.form).map(field => field.id)).toContain('status')
    expect(payload('all', {}, partial).columns.status).toBe(true)
    expect(payload('all', { columnMode: 'custom', customColumns: ['name'] }, partial).columns.status).toBe(false)
  })

  it('offers only explicitly visible supported fields and keeps removed fields opt-in', () => {
    const visible = payload('all', { columnMode: 'visible' }).columns
    expect(Object.keys(visible).filter(key => visible[key])).toEqual(['created_at', 'name'])
    expect(visible).not.toHaveProperty('actions')
    expect(visible).not.toHaveProperty('signing_status')
    const custom = payload('all', { columnMode: 'custom', customColumns: ['hidden', 'old', 'actions'] }).columns
    expect(Object.keys(custom).filter(key => custom[key])).toEqual(['hidden', 'old'])
    expect(() => payload('all', { columnMode: 'custom', customColumns: [] })).toThrow('no_export_columns')
  })

  it('never interprets absent optional metadata as an enabled visible column', () => {
    const source = context({ form: { ...form, enable_partial_submissions: true }, columns: { name: true } })
    const columns = payload('selected', { format: 'csv', columnMode: 'visible' }, source).columns
    expect(columns.created_at).toBe(false)
    expect(columns.status).toBe(false)
    expect(Object.keys(columns).filter(id => columns[id])).toEqual(['name'])
  })

  it('requires explicit table-column context before visible-fields data export', () => {
    const standalone = context({ columns: {}, submission: { id: 9 } })
    expect(hasVisibleExportColumns(standalone)).toBe(false)
    expect(() => payload('one', { columnMode: 'visible' }, standalone)).toThrow('no_visible_export_columns')
    expect(hasVisibleExportColumns(context({ columns: { actions: true, status: true } }))).toBe(false)
    expect(hasVisibleExportColumns(context({ columns: { name: true } }))).toBe(true)
  })

  it('preserves offered campaign columns in visible/custom modes without allowing arbitrary metadata', () => {
    const source = context({
      columns: {
        name: true,
        'meta.attribution.utm_source': true,
        'meta.attribution.utm_campaign': false,
        'meta.attribution.unknown': true,
        'meta.private': true,
        ip_address: true,
        signing_status: true,
      },
    })
    const fields = exportFields(source.form, source.columns)
    expect(fields.find(field => field.id === 'meta.attribution.utm_source').labelKey)
      .toBe('forms.submissions.attribution.utm_source')
    expect(fields.some(field => field.id === 'meta.attribution.gclid')).toBe(false)
    const visible = payload('selected', { columnMode: 'visible' }, source).columns
    expect(visible['meta.attribution.utm_source']).toBe(true)
    expect(visible['meta.attribution.utm_campaign']).toBe(false)
    for (const id of ['meta.attribution.unknown', 'meta.private', 'ip_address', 'signing_status']) {
      expect(visible).not.toHaveProperty(id)
      expect(Object.keys(visible)).not.toContain(id)
    }
    const custom = payload('selected', { columnMode: 'custom', customColumns: ['meta.attribution.utm_campaign', 'meta.private'] }, source).columns
    expect(custom['meta.attribution.utm_campaign']).toBe(true)
    expect(Object.keys(custom).filter(id => custom[id])).toEqual(['meta.attribution.utm_campaign'])
    expect(payload('all', {}, source).columns['meta.attribution.utm_source']).toBe(false)
    expect(hasVisibleExportColumns({ ...source, columns: { 'meta.attribution.utm_source': true } })).toBe(true)
  })

  it('restricts individual exports to the explicit submission even without a known count', () => {
    const single = context({ submission: { id: 9 }, selectedIds: [4], totalCount: null })
    expect(exportScopes(single)).toEqual([{ value: 'one', count: 1 }])
    expect(payload('one', { format: 'json' }, single)).toMatchObject({ submissionIds: [9], format: 'json' })
    expect(() => payload('all', {}, single)).toThrow()
    expect(availableExportFormats(single)).toEqual(['pdf', 'xlsx', 'csv', 'json', 'attachments_zip'])
  })

  it('offers PDF ZIP for bulk and attachment ZIP only for forms with uploads', () => {
    expect(availableExportFormats(context())).toEqual(['xlsx', 'csv', 'json', 'pdf_zip', 'attachments_zip'])
    expect(availableExportFormats(context({ form: { id: 3, properties: [] } }))).not.toContain('attachments_zip')
    expect(payload('selected', { format: 'pdf_zip', customColumns: [] }).columns).toEqual({})
    expect(payload('all', { format: 'attachments_zip', columnMode: 'visible' }).columns).toEqual({})
  })

  it.each([
    { type: 'url', file_upload: true },
    { type: 'signature' },
    { type: 'files' },
  ])('offers attachment archives for active and removed upload-capable fields: %o', field => {
    for (const key of ['properties', 'removed_properties']) {
      const source = context({
        form: { id: 3, [key]: [{ id: 'upload', hidden: true, ...field }] },
      })
      expect(availableExportFormats(source)).toContain('attachments_zip')
      expect(payload('all', { format: 'attachments_zip' }, source).columns).toEqual({})
    }
  })

  it('retains attachment availability when an active field supersedes an old upload definition', () => {
    const source = context({
      form: {
        id: 3,
        properties: [{ id: 'changed', type: 'text', name: 'Current question' }],
        removed_properties: [{ id: 'changed', type: 'url', file_upload: true }],
      },
    })
    expect(exportFields(source.form).find(field => field.id === 'changed').type).toBe('text')
    expect(availableExportFormats(source)).toContain('attachments_zip')
  })

  it.each([undefined, false])('does not offer attachment ZIP for a normal URL field with upload flag %s', flag => {
    expect(availableExportFormats(context({
      form: { id: 3, properties: [{ id: 'website', type: 'url', file_upload: flag }] },
    }))).not.toContain('attachments_zip')
  })

  it('does not constrain attachment archives with data-column choices or stale field keys', () => {
    const source = context({
      form: {
        ...form,
        properties: [...form.properties, { id: 'hidden_file', type: 'files', hidden: true }],
        removed_properties: [{ id: 'old_file', type: 'files' }],
      },
    })
    expect(payload('all', { format: 'attachments_zip', columnMode: 'custom', customColumns: ['name'] }, source).columns)
      .toEqual({})
  })

  it('freezes selection and form fields rather than keeping references to paginated data', () => {
    const source = { form: structuredClone(form), selectedIds: [4], columns: { name: true }, search: 'Ada' }
    const frozen = createExportContext(source)
    source.selectedIds.push(7)
    source.form.properties[0].name = 'Changed'
    source.columns.name = false
    expect(frozen.selectedIds).toEqual([4])
    expect(frozen.form.properties[0].name).toBe('Name')
    expect(frozen.columns.name).toBe(true)
  })
})

describe('submission export response delivery', () => {
  it.each([
    ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['csv', 'text/csv; charset=UTF-8'],
    ['json', 'application/json'],
    ['pdf_zip', 'application/zip'],
    ['attachments_zip', 'application/zip'],
  ])('preserves %s bytes and UTF-8 server filenames', async (format, mime) => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x00, 0xff, 0x80])
    const result = await parseExportResponse(
      response(bytes, mime, "attachment; filename=fallback; filename*=UTF-8''%D7%AA%D7%A9%D7%95%D7%91%D7%95%D7%AA"),
      context(), format,
    )
    expect(result.kind).toBe('file')
    expect(result.filename).toBe('תשובות')
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(bytes)
  })

  it('treats an explicit async JSON envelope differently from a JSON attachment', async () => {
    const json = JSON.stringify({ is_async: true, job_id: 'job-1' })
    expect(await parseExportResponse(response(json, 'application/json'), context(), 'xlsx'))
      .toEqual({ kind: 'job', jobId: 'job-1' })
    const file = await parseExportResponse(response(json, 'application/json', 'attachment; filename=data.json'), context(), 'json')
    expect(file.kind).toBe('file')
    expect(await file.blob.text()).toBe(json)
  })

  it('recognizes a JSON row array even when disposition is not exposed by CORS', async () => {
    const json = JSON.stringify([{ is_async: true, job_id: 'an answer, not a job' }])
    const file = await parseExportResponse(response(json, 'application/json'), context(), 'json')
    expect(file.kind).toBe('file')
    expect(await file.blob.text()).toBe(json)
  })

  it.each(['attachment; filename=data.json', ''])(
    'preserves the versioned JSON object with or without an exposed disposition header',
    async disposition => {
      const json = JSON.stringify({
        schema_version: 1,
        form: { id: 3, name: 'תגובות' },
        fields: [{ id: 'name', label: 'שם', type: 'text' }],
        submissions: [{ id: 8, name: 'נועה', is_async: true, job_id: 'answer data' }],
      }, null, 2)
      const result = await parseExportResponse(response(json, 'application/json; charset=UTF-8', disposition), context(), 'json')
      expect(result.kind).toBe('file')
      expect(await result.blob.text()).toBe(json)
      expect(result.filename).toMatch(/\.json$/)
    },
  )

  it('does not mistake an incomplete versioned object or JSON error for a successful export', async () => {
    await expect(parseExportResponse(response(JSON.stringify({
      schema_version: 1, form: { id: 3 }, fields: [], message: 'failed',
    }), 'application/json'), context(), 'json')).rejects.toThrow()
  })

  it.each([
    ['{"message":"Failure"}', 'application/json', '', 'xlsx'],
    ['{"is_async":true}', 'application/json', '', 'json'],
    ['{"is_async":"true","job_id":"x"}', 'application/json', '', 'csv'],
    ['<html>Log in</html>', 'text/html', '', 'xlsx'],
    ['{"error":"Failure"}', 'application/json', 'attachment', 'xlsx'],
    ['', 'text/csv', 'attachment', 'csv'],
  ])('rejects invalid/error content rather than reporting a file ready', async (body, mime, disposition, format) => {
    await expect(parseExportResponse(response(body, mime, disposition), context(), format)).rejects.toThrow()
  })

  it('caps stream reads and cancels oversized direct responses', async () => {
    const cancel = vi.fn()
    const stream = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(65 * 1024 * 1024)) },
      cancel,
    })
    await expect(parseExportResponse({
      ok: true, headers: new Headers({ 'content-type': 'application/zip' }), body: stream,
    }, context(), 'pdf_zip')).rejects.toThrow('invalid_export_size')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('reads a streamed binary response across chunks without changing its bytes', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([0x50, 0x4b]))
        controller.enqueue(new Uint8Array([0x00, 0xff, 0x80]))
        controller.close()
      },
    })
    const file = await parseExportResponse({
      ok: true, headers: new Headers({ 'content-type': 'application/zip' }), body: stream,
    }, context(), 'pdf_zip')
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(new Uint8Array([0x50, 0x4b, 0x00, 0xff, 0x80]))
  })

  it('rejects a stream interrupted during download', async () => {
    const stream = new ReadableStream({
      start(controller) { controller.error(new Error('connection interrupted')) },
    })
    await expect(parseExportResponse({
      ok: true, headers: new Headers({ 'content-type': 'application/zip' }), body: stream,
    }, context(), 'pdf_zip')).rejects.toThrow('connection interrupted')
  })

  it('does not read the body when headers already reveal a wrong type or excessive size', async () => {
    const body = { getReader: vi.fn(), cancel: vi.fn() }
    await expect(parseExportResponse({
      ok: true, headers: new Headers({ 'content-type': 'application/zip', 'content-length': '999999999' }), body,
    }, context(), 'pdf_zip')).rejects.toThrow()
    expect(body.getReader).not.toHaveBeenCalled()
    expect(body.cancel).toHaveBeenCalledOnce()
  })

  it('decodes bounded JSON errors from the stream API without treating them as downloads', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ message: 'Use fewer fields or CSV/JSON.' })))
        controller.close()
      },
    })
    const error = { status: 422, data: body, response: { headers: new Headers({ 'content-type': 'application/json' }) } }
    const normalized = await normalizeExportError(error)
    expect(normalized.status).toBe(422)
    expect(normalized.data.message).toBe('Use fewer fields or CSV/JSON.')
  })

  it('preserves a Hebrew validation message from a non-OK raw blob response', async () => {
    const message = 'העמודות מכילות ערכים לא תקינים: status'
    const raw = response(JSON.stringify({ message, errors: { columns: [message] } }), 'application/json')
    await expect(parseExportResponse({ ...raw, ok: false, status: 422 }, context(), 'xlsx'))
      .rejects.toMatchObject({ status: 422, data: { message, errors: { columns: [message] } } })
  })

  it('preserves an error JSON envelope even when the transport resolves it successfully', async () => {
    const message = 'לא ניתן להכין את הייצוא'
    await expect(parseExportResponse(response(JSON.stringify({ message }), 'application/json'), context(), 'xlsx'))
      .rejects.toMatchObject({ data: { message } })
  })

  it('keeps the original failure if an error body is invalid or too large', async () => {
    const error = { status: 422, data: new Blob(['x'.repeat(65 * 1024)], { type: 'application/json' }) }
    expect(await normalizeExportError(error)).toBe(error)
    const invalid = { data: new Blob(['not json'], { type: 'application/json' }) }
    expect(await normalizeExportError(invalid)).toBe(invalid)
  })

  it('uses generated signed archive links without fetching or buffering the archive', () => {
    expect(generatedExportDownload({
      file_url: 'https://example.test/private/archive?signature=signed', filename: 'responses.zip', content_type: 'application/zip',
    }, context(), 'pdf_zip')).toEqual({
      url: 'https://example.test/private/archive?signature=signed', filename: 'responses.zip',
    })
    expect(() => generatedExportDownload({ file_url: 'javascript:alert(1)' }, context(), 'pdf_zip')).toThrow()
    expect(() => generatedExportDownload({ file_url: 'https://example.test', content_type: 'text/html' }, context(), 'pdf_zip')).toThrow()
    expect(() => generatedExportDownload({}, context(), 'pdf_zip')).toThrow()
  })
})

/**
 * Splitting a download into one row per line item.
 *
 * The load-bearing rule: an owner who did not ask for it gets the file they
 * have always got. Their pivot tables and scripts are pointed at that shape.
 */
describe('one row per item', () => {
  const repeaterForm = {
    ...form,
    properties: [
      ...form.properties,
      {
        id: 'lines', name: 'סעיפים תקציביים', type: 'repeater',
        repeater: { fields: [{ id: 'budget', name: 'סעיף', type: 'text' }] },
      },
    ],
  }

  function repeaterContext() {
    return context({ form: repeaterForm })
  }

  it('offers the split only where a row can hold it', () => {
    const source = repeaterContext()
    expect(canSplitByItem(source, 'csv')).toBe(true)
    expect(canSplitByItem(source, 'xlsx')).toBe(true)

    // JSON keeps its nesting and the archives are one file per response, so
    // neither has a row to split.
    expect(canSplitByItem(source, 'json')).toBe(false)
    expect(canSplitByItem(source, 'pdf_zip')).toBe(false)
  })

  it('does not offer it on a form with nothing repeatable', () => {
    expect(canSplitByItem(context(), 'csv')).toBe(false)
    expect(itemRowGroups(form)).toEqual([])
  })

  it('sends the choice the owner made', () => {
    const sent = payload('all', { itemGroupId: 'lines', format: 'csv' }, repeaterContext())
    expect(sent.row_mode).toBe('items')
    expect(sent.repeater_field_id).toBe('lines')
  })

  it('leaves an unasked-for export byte-for-byte the shape it was', () => {
    const sent = payload('all', {}, repeaterContext())
    expect(sent.row_mode).toBeUndefined()
    expect(sent.repeater_field_id).toBeUndefined()
  })

  it('drops a stale choice rather than failing the download', () => {
    // The owner picked the split, then switched to JSON. They still want their
    // responses; the split is the part that cannot apply.
    const sent = payload('all', { itemGroupId: 'lines', format: 'json' }, repeaterContext())
    expect(sent.row_mode).toBeUndefined()
    expect(sent.format).toBe('json')

    // Same for a group that is no longer on the form.
    const gone = payload('all', { itemGroupId: 'deleted', format: 'csv' }, repeaterContext())
    expect(gone.row_mode).toBeUndefined()
  })

  it('will not split by a group that only exists in the form history', () => {
    const source = context({
      form: { ...form, removed_properties: [{ id: 'old_lines', name: 'ישן', type: 'repeater' }] },
    })

    // Its questions are gone, so every column would be blank.
    expect(itemRowGroups(source.form).map(group => group.id)).not.toContain('old_lines')
  })
})
