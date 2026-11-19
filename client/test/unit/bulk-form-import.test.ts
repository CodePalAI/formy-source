// @vitest-environment jsdom
import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  bulkImport: { start: vi.fn(), status: vi.fn() },
}))
vi.mock('~/api/forms', () => ({ formsApi: api }))

import { IMPORT_BATCH_SIZE, useBulkFormImport } from '~/composables/forms/useBulkFormImport'

/**
 * Formy — importing an archive of printable documents.
 *
 * An organisation with hundreds of forms uploads them in one go, so the two
 * things worth pinning are the ones a happy-path click-through would never
 * reach: that the drop is cut into batches the server will actually accept,
 * and that a document the server could not read is reported by name instead of
 * disappearing into a success count.
 */

const scopes = []
const locale = ref('en')

function setup() {
  const scope = effectScope()
  scopes.push(scope)

  return { ...scope.run(useBulkFormImport), scope }
}

function settle() {
  return Promise.resolve().then().then().then().then()
}

function file(name, { size = 1024, type = 'application/pdf' } = {}) {
  return { name, size, type }
}

function accepted(names) {
  return { accepted: names.map((name, index) => ({ completion_id: `c-${name}-${index}`, file_name: name })), rejected: [] }
}

beforeEach(() => {
  vi.useFakeTimers()
  locale.value = 'en'
  vi.stubGlobal('useI18n', () => ({ locale }))
  api.bulkImport.start.mockReset()
  api.bulkImport.status.mockReset()
})

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each(['upload', 'poll', 'run', 'rejection', 'worker'])('%s error messages', (stage) => {
  it.each([
    { language: 'he', message: 'Server Error', expected: null },
    { language: 'he', message: 'אין הרשאה', expected: 'אין הרשאה' },
    { language: 'en', message: 'Server Error', expected: 'Server Error' },
  ])('uses readable copy for $language: $message', async ({ language, message, expected }) => {
    locale.value = language
    api.bulkImport.start.mockResolvedValue({ accepted: [{ completion_id: 'c-1' }], rejected: [] })
    api.bulkImport.status.mockResolvedValue({ documents: [] })
    if (stage === 'upload') api.bulkImport.start.mockRejectedValue({ data: { message } })
    if (stage === 'poll') api.bulkImport.status.mockRejectedValue({ data: { message } })
    if (stage === 'run') api.bulkImport.status.mockImplementation(() => { throw Object.assign(new Error('Request failed'), { data: { message } }) })
    if (stage === 'rejection') api.bulkImport.start.mockResolvedValue({ accepted: [], rejected: [{ message }] })
    if (stage === 'worker') api.bulkImport.status.mockResolvedValue({ documents: [{ completion_id: 'c-1', status: 'failed', error: message }] })

    const importer = setup()
    await importer.run(4, [file('a.pdf')])

    if (stage === 'poll' || stage === 'run') {
      expect(importer.state.value).toBe(stage === 'poll' ? 'reading' : 'failed')
      expect(importer.error.value).toBe(expected)
    } else {
      expect(importer.failed.value[0]).toMatchObject({ name: 'a.pdf', error: expected })
    }
  })
})

describe('screening a drop', () => {
  it('uses the supplied server ceiling for each file without treating it as the batch ceiling', () => {
    const importer = setup()
    const maxBytes = 2 * 1024 * 1024
    const { accepted: keep, rejected } = importer.select([
      file('first.pdf', { size: maxBytes }),
      file('second.docx', { size: maxBytes }),
      file('too-large.pdf', { size: maxBytes + 1 }),
    ], maxBytes)

    expect(keep.map(f => f.name)).toEqual(['first.pdf', 'second.docx'])
    expect(rejected).toEqual([{ name: 'too-large.pdf', reason: 'document_too_large' }])
  })

  it('keeps supported documents and names the ones it skips', () => {
    const importer = setup()

    const { accepted: keep, rejected } = importer.select([
      file('form.pdf'),
      file('notes.txt', { type: 'text/plain' }),
      file('slides.key', { type: 'application/x-iwork-keynote-sffkey' }),
      file('letter.doc', { type: '' }),
    ])

    expect(keep.map(f => f.name)).toEqual(['form.pdf', 'notes.txt', 'letter.doc'])
    expect(rejected).toEqual([{ name: 'slides.key', reason: 'document_unsupported' }])
  })

  it('skips a file too large for the reader rather than failing the whole drop', () => {
    const importer = setup()

    const { accepted: keep, rejected } = importer.select([
      file('huge.pdf', { size: 40 * 1024 * 1024 }),
      file('small.pdf'),
    ])

    expect(keep.map(f => f.name)).toEqual(['small.pdf'])
    expect(rejected[0].reason).toBe('document_too_large')
  })
})

describe('uploading an archive', () => {
  it('cuts the drop into batches the server will accept', async () => {
    const files = Array.from({ length: IMPORT_BATCH_SIZE + 3 }, (_, index) => file(`form-${index}.pdf`))
    api.bulkImport.start.mockImplementation((_workspace, batch) => Promise.resolve(accepted(batch.map(f => f.name))))
    api.bulkImport.status.mockResolvedValue({ documents: [] })

    const importer = setup()
    importer.run(4, files)
    await settle()

    expect(api.bulkImport.start).toHaveBeenCalledTimes(2)
    expect(api.bulkImport.start.mock.calls[0][1]).toHaveLength(IMPORT_BATCH_SIZE)
    expect(api.bulkImport.start.mock.calls[1][1]).toHaveLength(3)
    expect(importer.total.value).toBe(IMPORT_BATCH_SIZE + 3)
  })

  it('reports a rejected file against its own row instead of the batch', async () => {
    api.bulkImport.start.mockResolvedValue({
      accepted: [{ completion_id: 'c-1', file_name: 'a.pdf' }],
      rejected: [{ file_name: 'b.pdf', message: 'no allowance left' }],
    })
    api.bulkImport.status.mockResolvedValue({ documents: [{ completion_id: 'c-1', status: 'processing' }] })

    const importer = setup()
    importer.run(4, [file('a.pdf'), file('b.pdf')])
    await settle()

    expect(importer.documents.value[0]).toMatchObject({ name: 'a.pdf', status: 'reading' })
    expect(importer.documents.value[1]).toMatchObject({ name: 'b.pdf', status: 'failed', error: 'no allowance left' })
  })

  it('fails only the batch that could not be uploaded', async () => {
    api.bulkImport.start.mockRejectedValue({ data: { message: 'upload refused' } })

    const importer = setup()
    importer.run(4, [file('a.pdf')])
    await settle()

    expect(importer.documents.value[0]).toMatchObject({ status: 'failed', error: 'upload refused' })
    expect(importer.state.value).toBe('completed')
  })
})

describe('watching the reads', () => {
  it('turns a finished read into a form and a failed one into a named failure', async () => {
    api.bulkImport.start.mockResolvedValue({
      accepted: [
        { completion_id: 'c-1', file_name: 'a.pdf' },
        { completion_id: 'c-2', file_name: 'b.pdf' },
      ],
      rejected: [],
    })
    api.bulkImport.status.mockResolvedValue({
      documents: [
        { completion_id: 'c-1', status: 'completed', form: { id: 9, slug: 'a-form' } },
        { completion_id: 'c-2', status: 'failed', error: 'unreadable scan' },
      ],
    })

    const importer = setup()
    importer.run(4, [file('a.pdf'), file('b.pdf')])
    await settle()
    await settle()

    expect(importer.imported.value.map(d => d.name)).toEqual(['a.pdf'])
    expect(importer.failed.value[0]).toMatchObject({ name: 'b.pdf', error: 'unreadable scan' })
    expect(importer.progress.value).toBe(100)
  })

  it('treats a read that produced no form as a failure, not a silent success', async () => {
    api.bulkImport.start.mockResolvedValue({ accepted: [{ completion_id: 'c-1', file_name: 'a.pdf' }], rejected: [] })
    api.bulkImport.status.mockResolvedValue({ documents: [{ completion_id: 'c-1', status: 'completed', form: null }] })

    const importer = setup()
    importer.run(4, [file('a.pdf')])
    await settle()
    await settle()

    expect(importer.imported.value).toHaveLength(0)
    expect(importer.failed.value).toHaveLength(1)
  })

  it('keeps watching after a dropped status request', async () => {
    api.bulkImport.start.mockResolvedValue({ accepted: [{ completion_id: 'c-1', file_name: 'a.pdf' }], rejected: [] })
    api.bulkImport.status
      .mockRejectedValueOnce({ message: 'network' })
      .mockResolvedValue({ documents: [{ completion_id: 'c-1', status: 'completed', form: { id: 1, slug: 's' } }] })

    const importer = setup()
    importer.run(4, [file('a.pdf')])
    await settle()
    await settle()

    expect(importer.documents.value[0].status).toBe('reading')

    await vi.advanceTimersByTimeAsync(3000)
    await settle()

    expect(importer.documents.value[0].status).toBe('imported')
  })

  it('stops writing state once the run is abandoned', async () => {
    api.bulkImport.start.mockResolvedValue({ accepted: [{ completion_id: 'c-1', file_name: 'a.pdf' }], rejected: [] })
    api.bulkImport.status.mockResolvedValue({ documents: [{ completion_id: 'c-1', status: 'completed', form: { id: 1, slug: 's' } }] })

    const importer = setup()
    importer.run(4, [file('a.pdf')])
    await settle()

    importer.reset()

    await vi.advanceTimersByTimeAsync(10_000)
    await settle()

    expect(importer.documents.value).toEqual([])
    expect(importer.state.value).toBe('idle')
  })
})
