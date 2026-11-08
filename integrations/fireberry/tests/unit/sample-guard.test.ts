import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleOnlyFrom } from '../../src/core/env'
import type { RequestItem, ReturnSummary } from '../../src/core/types'

/*
 * Development builds are tested inside a real Fireberry organization, so they
 * write only to records whose name carries "(דוגמה)": fields, notes and the
 * signed PDF alike. The guard reads the name of the record actually written,
 * at the moment of writing; a caller cannot vouch for it.
 */

const SAMPLE = '11111111-1111-4111-8111-111111111111'
const REAL = '22222222-2222-4222-8222-222222222222'
const UNREADABLE = '33333333-3333-4333-8333-333333333333'
const MARK_INSIDE = '55555555-5555-4555-8555-555555555555'
const ANSWERS_FOR_ANOTHER = '66666666-6666-4666-8666-666666666666'

const names: Record<string, string> = {
  [SAMPLE]: 'שמרית נרקיס (דוגמה)',
  [REAL]: 'לקוח אמיתי בע"מ',
  [MARK_INSIDE]: 'חברת (דוגמה) אמיתית בע"מ',
}

const host = {
  update: vi.fn(),
  create: vi.fn(),
  upload: vi.fn(),
  query: vi.fn(),
  contextRecord: SAMPLE,
}

class FakeSdk {
  context: unknown = null
  api = {
    update: async (...args: unknown[]) => {
      host.update(...args)
      return { success: true }
    },
    create: async (...args: unknown[]) => {
      host.create(...args)
      return { success: true, data: { Record: { noteid: 'note-1' } } }
    },
    v3: {
      query: async (payload: { filter: { conditions: { value: string }[] }[] }) => {
        host.query(payload)
        const id = payload.filter[0]?.conditions[0]?.value ?? ''
        if (id === UNREADABLE) return { success: false }
        // A host that answers with another record than the one asked for.
        if (id === ANSWERS_FOR_ANOTHER) return { success: true, data: [{ accountid: SAMPLE.toUpperCase(), accountname: names[SAMPLE] }] }
        const name = names[id]
        return { success: true, data: name === undefined ? [] : [{ accountid: id.toUpperCase(), opportunityid: id.toUpperCase(), accountname: name, name }] }
      },
    },
  }

  async initializeContext(): Promise<void> {
    this.context = {
      user: { id: 'USER-1', organizationId: 'ORG-1', fullName: 'תומר גל', permissions: { objects: { 1: { create: true, read: true, update: true, delete: false } }, features: {} } },
      record: {
        id: host.contextRecord,
        type: 1,
        storage: {
          uploadFile: async (file: File) => {
            host.upload(file)
            return { id: 'file-1' }
          },
        },
      },
    }
  }
}

async function loadSdk(sampleOnly: boolean) {
  vi.resetModules()
  vi.doMock('@fireberry/sdk/client', () => ({ default: FakeSdk }))
  vi.doMock('../../src/core/env', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../src/core/env')>()),
    SAMPLE_ONLY: sampleOnly,
  }))
  const sdk = await import('../../src/core/sdk')
  await sdk.connectToHost()
  return sdk
}

beforeEach(() => {
  host.update.mockClear()
  host.create.mockClear()
  host.upload.mockClear()
  host.query.mockClear()
  host.contextRecord = SAMPLE
  // Framed by Fireberry: the SDK wrapper refuses to talk to anyone else.
  Object.defineProperty(window, 'parent', { value: {}, configurable: true })
  Object.defineProperty(document, 'referrer', { value: 'https://app.fireberry.com/', configurable: true })
})

afterEach(() => {
  vi.doUnmock('@fireberry/sdk/client')
  vi.doUnmock('../../src/core/env')
  vi.doUnmock('../../src/core/api')
  Object.defineProperty(window, 'parent', { value: window, configurable: true })
})

describe('which builds write only to "(דוגמה)" records', () => {
  it('is on in every development build unless it is explicitly turned off', () => {
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development' })).toBe(true)
    // `--target dev` builds in development mode, without Vite's DEV flag.
    expect(sampleOnlyFrom({ DEV: false, MODE: 'development' })).toBe(true)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development', VITE_FIREBERRY_SAMPLE_ONLY: '1' })).toBe(true)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development', VITE_FIREBERRY_SAMPLE_ONLY: 'false' })).toBe(true)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development', VITE_FIREBERRY_SAMPLE_ONLY: '' })).toBe(true)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development', VITE_FIREBERRY_SAMPLE_ONLY: '0' })).toBe(false)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'development', VITE_FIREBERRY_SAMPLE_ONLY: ' 0 ' })).toBe(false)
  })

  it('is never on in a production build, whatever the flag says', () => {
    expect(sampleOnlyFrom({ DEV: false, MODE: 'production' })).toBe(false)
    expect(sampleOnlyFrom({ DEV: false, MODE: 'production', VITE_FIREBERRY_SAMPLE_ONLY: '0' })).toBe(false)
    // It would refuse every write to real cards while a smoke test on sample cards passed.
    expect(sampleOnlyFrom({ DEV: false, MODE: 'production', VITE_FIREBERRY_SAMPLE_ONLY: '1' })).toBe(false)
    expect(sampleOnlyFrom({ DEV: true, MODE: 'production', VITE_FIREBERRY_SAMPLE_ONLY: '1' })).toBe(false)
  })
})

describe('writing to a card in a development build', () => {
  it('refuses a field update on a record without "(דוגמה)", whatever the caller believes', async () => {
    const sdk = await loadSdk(true)

    await expect(sdk.updateRecord(1, REAL, { telephone1: '0501234567' })).rejects.toMatchObject({ code: 'sample_only' })
    expect(host.update).not.toHaveBeenCalled()

    await sdk.updateRecord(1, SAMPLE, { telephone1: '0501234567' })
    expect(host.update).toHaveBeenCalledWith(1, SAMPLE, { telephone1: '0501234567' })
  })

  it('lets Formy add a timeline note only to a record whose name ends with "(דוגמה)"', async () => {
    const sdk = await loadSdk(true)

    expect(await sdk.mayWriteTo(1, REAL)).toBe(false)
    expect(await sdk.mayWriteTo(1, SAMPLE)).toBe(true)
    expect(await sdk.mayWriteTo(1, null)).toBe(false)
    // The browser never creates the note itself: Fireberry's SDK refuses to.
    expect(host.create).not.toHaveBeenCalled()
  })

  it('refuses to attach the signed PDF to a card without "(דוגמה)"', async () => {
    host.contextRecord = REAL
    const sdk = await loadSdk(true)
    const file = new File(['%PDF-1.7'], 'signed.pdf', { type: 'application/pdf' })

    await expect(sdk.uploadToRecord(file)).rejects.toMatchObject({ code: 'sample_only' })
    expect(host.upload).not.toHaveBeenCalled()
  })

  it('attaches the signed PDF to a "(דוגמה)" card', async () => {
    const sdk = await loadSdk(true)
    const file = new File(['%PDF-1.7'], 'signed.pdf', { type: 'application/pdf' })

    expect(await sdk.uploadToRecord(file)).toBe('file-1')
    expect(host.upload).toHaveBeenCalledOnce()
  })

  it('wants the mark at the end of the name, on the very record written', async () => {
    const sdk = await loadSdk(true)

    await expect(sdk.updateRecord(1, MARK_INSIDE, { a: 1 })).rejects.toMatchObject({ code: 'sample_only' })
    await expect(sdk.updateRecord(1, ANSWERS_FOR_ANOTHER, { a: 1 })).rejects.toMatchObject({ code: 'sample_only' })
    expect(await sdk.mayWriteTo(1, MARK_INSIDE)).toBe(false)
    expect(await sdk.mayWriteTo(1, ANSWERS_FOR_ANOTHER)).toBe(false)
    expect(host.update).not.toHaveBeenCalled()
    expect(host.create).not.toHaveBeenCalled()
  })

  it('refuses when the name cannot be read, the record is gone, or the object is unknown', async () => {
    const sdk = await loadSdk(true)

    await expect(sdk.updateRecord(1, UNREADABLE, { a: 1 })).rejects.toMatchObject({ code: 'sample_only' })
    await expect(sdk.updateRecord(1, '44444444-4444-4444-8444-444444444444', { a: 1 })).rejects.toMatchObject({ code: 'sample_only' })
    await expect(sdk.updateRecord(2, SAMPLE, { a: 1 })).rejects.toMatchObject({ code: 'sample_only' })
    expect(host.update).not.toHaveBeenCalled()
  })

  it('reads nothing extra and writes as asked in a production build', async () => {
    const sdk = await loadSdk(false)

    await sdk.updateRecord(1, REAL, { telephone1: '0501234567' })
    expect(host.update).toHaveBeenCalledOnce()
    expect(await sdk.mayWriteTo(1, REAL)).toBe(true)
    expect(host.query).not.toHaveBeenCalled()
  })
})

describe('a returned form, written to the card in the browser', () => {
  async function applyTo(recordId: string, sampleOnly: boolean) {
    const summary: ReturnSummary = {
      id: 7, status: 'pending', mode: null, file_status: 'skipped', note_status: 'pending', filled: 0, open_conflicts: 0,
      applied_at: null, last_error: null,
      fields: [{ target: 'self', object_type: 1, record_id: recordId, fb_field: 'telephone1', fb_type: 'telephone', label: 'טלפון', value: '0501234567', display: '050-1234567', old: null, action: 'pending', decision: null }],
    }
    const applied = vi.fn(async (_id: number, _body: Record<string, unknown>) => ({ return: { ...summary, status: 'applied' as const } }))
    vi.doMock('../../src/core/api', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../src/core/api')>()),
      api: {
        claim: async () => ({ claim: 'claim-1', return: summary, file_name: null }),
        applied,
        returnFile: async () => new Blob(),
      },
    }))
    await loadSdk(sampleOnly)
    const { applyInApp } = await import('../../src/app/writeback')
    const item = { record: { object_type: 1, record_id: recordId, label: 'שמרית נרקיס (דוגמה)' }, return: summary } as unknown as RequestItem

    await applyInApp(item, { canUpdate: () => true, canAttachFiles: false })

    return applied.mock.calls[0]?.[1] as { fields: { action: string }[]; note?: { status: string } }
  }

  it('in a development build, writes nothing to a card without "(דוגמה)" and tells Formy the fields failed and to skip the note', async () => {
    const body = await applyTo(REAL, true)

    expect(host.update).not.toHaveBeenCalled()
    expect(host.create).not.toHaveBeenCalled()
    expect(body.fields.map((field) => field.action)).toEqual(['failed'])
    expect(body.note).toEqual({ status: 'skipped' })
  })

  it('leaves the note to Formy on a "(דוגמה)" card, and never asks the SDK to create one', async () => {
    const body = await applyTo(SAMPLE, true)

    expect(host.update).toHaveBeenCalledWith(1, SAMPLE, { telephone1: '0501234567' })
    expect(body.fields.map((field) => field.action)).toEqual(['filled'])
    expect(body.note).toBeUndefined()
    expect(host.create).not.toHaveBeenCalled()
  })

  it('leaves the note to Formy in a production build', async () => {
    const body = await applyTo(REAL, false)

    expect(host.update).toHaveBeenCalledWith(1, REAL, { telephone1: '0501234567' })
    expect(body.note).toBeUndefined()
    expect(host.create).not.toHaveBeenCalled()
  })
})

describe('deciding a conflict, in a development build', () => {
  const summary: ReturnSummary = {
    id: 8, status: 'needs_approval', mode: 'in_app', file_status: 'skipped', note_status: 'created', filled: 0, open_conflicts: 1,
    applied_at: null, last_error: null, fields: [],
  }
  const conflict = (recordId: string): ReturnSummary['fields'][number] => ({
    target: 'account', object_type: 1, record_id: recordId, fb_field: 'telephone1', fb_type: 'telephone', label: 'טלפון',
    value: '0501234567', display: '050-1234567', old: '0529999999', action: 'conflict', decision: null,
  })

  async function load() {
    const decisions = vi.fn(async () => ({ return: summary }))
    vi.doMock('../../src/core/api', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../../src/core/api')>()),
      api: { decisions },
    }))
    await loadSdk(true)
    const { decideConflict } = await import('../../src/app/writeback')
    return { decideConflict, decisions }
  }

  it('writes "update" only to a card whose own name carries the mark, whatever card the panel is on', async () => {
    const { decideConflict, decisions } = await load()
    const ctx = { canUpdate: () => true, canAttachFiles: false }

    // The deal is a sample; the customer card behind it is not.
    await expect(decideConflict(summary, conflict(REAL), 'update', ctx)).rejects.toMatchObject({ code: 'sample_only' })
    expect(host.update).not.toHaveBeenCalled()
    expect(decisions).not.toHaveBeenCalled()

    await decideConflict(summary, conflict(SAMPLE), 'update', ctx)
    expect(host.update).toHaveBeenCalledWith(1, SAMPLE, { telephone1: '0501234567' })
    expect(decisions).toHaveBeenCalledWith(8, [{ target: 'account', fb_field: 'telephone1', decision: 'update', applied: true }])
  })

  it('records "keep" without writing anything', async () => {
    const { decideConflict, decisions } = await load()

    await decideConflict(summary, conflict(REAL), 'keep', { canUpdate: () => true, canAttachFiles: false })
    expect(host.update).not.toHaveBeenCalled()
    expect(decisions).toHaveBeenCalledWith(8, [{ target: 'account', fb_field: 'telephone1', decision: 'keep' }])
  })
})
