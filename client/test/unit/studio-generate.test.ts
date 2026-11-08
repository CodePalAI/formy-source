import { afterEach, describe, expect, it, vi } from 'vitest'
import { asksBeforeSwitch, generateConflict, hasChanges, hasRevision, specChanges, waitWhileGenerating } from '~/lib/studio/generate'

const field = (label: string, type = 'text') => ({ type, label, width: 'half', options: [] })

const before = {
  title: 'בקשה לעבודה היברידית',
  sections: [
    { n: 1, title: 'פרטי העובד', rows: [[field('שם מלא'), field('טלפון', 'phone')]] },
    { n: 2, title: 'ימים מבוקשים', rows: [[field('יום ראשון', 'checkbox'), field('יום שני', 'checkbox')]] },
    { n: 3, title: 'אישור ממונה', rows: [[field('שם הממונה')]] },
  ],
  signatures: [{ role: 'המבקש' }, { role: 'ממונה ישיר' }],
}

/**
 * A follow-up's change, named from the form itself: sections are matched by
 * title, because adding one renumbers the rest.
 */
describe('what a follow-up changed in a generated form', () => {
  it('names a section added in the middle, not the ones it pushed down', () => {
    const after = {
      ...before,
      sections: [
        before.sections[0],
        before.sections[1],
        { n: 3, title: 'פרטי בנק', rows: [[field('שם הבנק'), field('מספר סניף'), field('מספר חשבון')], [field('שם בעל החשבון'), field('מספר זהות', 'id_number')]] },
        { ...before.sections[2], n: 4 },
      ],
    }
    const changes = specChanges(before, after)
    expect(changes).toEqual({ added: [{ n: 3, title: 'פרטי בנק', fields: 5 }], updated: [], removed: [], signatures: false, renamed: null })
    expect(hasChanges(changes)).toBe(true)
  })

  it('names a section whose fields changed, one removed, the signatures and a new title', () => {
    const after = {
      title: 'בקשה לעבודה מהבית',
      sections: [
        { n: 1, title: 'פרטי העובד', rows: [[field('שם מלא'), field('טלפון', 'phone'), field('מספר זהות', 'id_number')]] },
        before.sections[1],
      ],
      signatures: [{ role: 'המבקש' }],
    }
    expect(specChanges(before, after)).toEqual({
      added: [],
      updated: [{ n: 1, title: 'פרטי העובד', fields: 3, addedFields: ['מספר זהות'], removedFields: [], renamedFields: [], renamedFrom: null }],
      removed: [{ title: 'אישור ממונה' }],
      signatures: true,
      renamed: 'בקשה לעבודה מהבית',
    })
  })

  it('names the fields an updated section gained and lost, and none when only a type changed', () => {
    const after = {
      ...before,
      sections: [
        { n: 1, title: 'פרטי העובד', rows: [[field('שם מלא'), field('טלפון', 'text')]] },
        { n: 2, title: 'ימים מבוקשים', rows: [[field('יום ראשון', 'checkbox'), field('יום שלישי', 'checkbox')]] },
        before.sections[2],
      ],
    }
    expect(specChanges(before, after)?.updated).toEqual([
      { n: 1, title: 'פרטי העובד', fields: 2, addedFields: [], removedFields: [], renamedFields: [], renamedFrom: null },
      { n: 2, title: 'ימים מבוקשים', fields: 2, addedFields: ['יום שלישי'], removedFields: ['יום שני'], renamedFields: [], renamedFrom: null },
    ])
  })

  it('keeps all added and removed field labels for natural change summaries', () => {
    const after = {
      ...before,
      sections: [
        { n: 1, title: 'פרטי העובד', rows: [[field('שם מלא'), field('מספר זהות', 'id_number'), field('דוא״ל', 'email'), field('מחלקה')]] },
        before.sections[1],
        before.sections[2],
      ],
    }
    expect(specChanges(before, after)?.updated).toEqual([
      { n: 1, title: 'פרטי העובד', fields: 4, addedFields: ['מספר זהות', 'דוא״ל', 'מחלקה'], removedFields: ['טלפון'], renamedFields: [], renamedFrom: null },
    ])
  })

  it('names a section that gained, changed or lost its own signer', () => {
    const signed = JSON.parse(JSON.stringify(before))
    signed.sections[2].signer = { role: 'מנהל/ת המחלקה' }
    const added = specChanges(before, signed)
    expect(added?.updated).toEqual([expect.objectContaining({ title: 'אישור ממונה', signer: 'מנהל/ת המחלקה' })])

    const removed = specChanges(signed, before)
    expect(removed?.updated).toEqual([expect.objectContaining({ title: 'אישור ממונה', signer: '' })])

    // The same signer on both sides is no change.
    expect(hasChanges(specChanges(signed, JSON.parse(JSON.stringify(signed))))).toBe(false)
  })

  it('says nothing changed for the same form, and has nothing to compare on the first one', () => {
    expect(hasChanges(specChanges(before, JSON.parse(JSON.stringify(before))))).toBe(false)
    expect(specChanges(null, before)).toBeNull()
    expect(hasChanges(null)).toBe(false)
  })
})

describe('what a follow-up changed, by the ids the API keeps', () => {
  const idField = (id: string, label: string, type = 'text') => ({ id, type, label, width: 'half', options: [] })
  const withIds = {
    title: 'בקשה לעבודה היברידית',
    sections: [
      { id: 's1', n: 1, title: 'פרטי העובד', rows: [[idField('f1', 'שם מלא'), idField('f2', 'טלפון', 'phone')]] },
      { id: 's2', n: 2, title: 'אישור ממונה', rows: [[idField('f3', 'שם הממונה')]] },
    ],
    signatures: [{ role: 'המבקש' }],
  }

  it('reads a renamed section as changed, with its former title, not as one removed and one added', () => {
    const after = { ...withIds, sections: [{ ...withIds.sections[0], title: 'פרטי המבקש' }, withIds.sections[1]] }
    expect(specChanges(withIds, after)).toEqual({
      added: [],
      updated: [{ n: 1, title: 'פרטי המבקש', fields: 2, addedFields: [], removedFields: [], renamedFields: [], renamedFrom: 'פרטי העובד' }],
      removed: [],
      signatures: false,
      renamed: null,
    })
  })

  it('names a renamed field by its old and new label, and fields added or removed by id', () => {
    const after = {
      ...withIds,
      sections: [
        { ...withIds.sections[0], rows: [[idField('f1', 'שם פרטי ושם משפחה'), idField('f4', 'דוא״ל', 'email')]] },
        withIds.sections[1],
      ],
    }
    expect(specChanges(withIds, after)?.updated).toEqual([
      { n: 1, title: 'פרטי העובד', fields: 2, addedFields: ['דוא״ל'], removedFields: ['טלפון'], renamedFields: [{ from: 'שם מלא', to: 'שם פרטי ושם משפחה' }], renamedFrom: null },
    ])
  })

  it('tells a new section with an old title from the old one, by id', () => {
    const after = { ...withIds, sections: [withIds.sections[0], { id: 's3', n: 2, title: 'אישור ממונה', rows: [[idField('f9', 'חתימה')]] }] }
    const changes = specChanges(withIds, after)
    expect(changes?.added).toEqual([{ n: 2, title: 'אישור ממונה', fields: 1 }])
    expect(changes?.removed).toEqual([{ title: 'אישור ממונה' }])
  })

  it('says nothing changed when the ids, labels and types are the same', () => {
    expect(hasChanges(specChanges(withIds, JSON.parse(JSON.stringify(withIds))))).toBe(false)
  })
})

describe('a new form\'s turn, sent again safely', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads a refused turn as stale or still running, with the form as it stands', () => {
    const state = { generated_form_id: 'g1', revision: 3, conflict: 'stale', reply_he: 'הוספתי סעיף', spec: { title: 'x' } }
    expect(generateConflict({ status: 409, data: state })).toEqual({ kind: 'stale', state })
    expect(generateConflict({ statusCode: 409, data: { ...state, conflict: 'in_progress' } })?.kind).toBe('in_progress')
    expect(generateConflict({ status: 409, data: { message: 'other' } })).toBeNull()
    expect(generateConflict({ status: 422, data: state })).toBeNull()
    expect(generateConflict(new Error('offline'))).toBeNull()
  })

  it('knows a server that keeps revisions by the revision itself', () => {
    expect(hasRevision({ revision: 0 })).toBe(true)
    expect(hasRevision({ revision: 2 })).toBe(true)
    expect(hasRevision({ revision: null })).toBe(false)
    expect(hasRevision({})).toBe(false)
  })

  it('waits while the form is generating, then hands it over', async () => {
    vi.useFakeTimers()
    const answers = [{ status: 'generating' }, { status: 'generating' }, { status: 'ready', revision: 2 }]
    const fetchForm = vi.fn(() => Promise.resolve(answers.shift()))
    const done = waitWhileGenerating(fetchForm, { interval: 3000, timeout: 90000 })
    await vi.advanceTimersByTimeAsync(6000)
    await expect(done).resolves.toEqual({ status: 'ready', revision: 2 })
    expect(fetchForm).toHaveBeenCalledTimes(3)
  })

  it('keeps waiting through a look that failed: the turn goes on on the server', async () => {
    vi.useFakeTimers()
    const answers = [Promise.reject(Object.assign(new Error('offline'), { status: 0 })), Promise.resolve({ status: 'ready', revision: 3 })]
    answers[0].catch(() => {})
    const fetchForm = vi.fn(() => answers.shift())
    const done = waitWhileGenerating(fetchForm, { interval: 3000, timeout: 90000 })
    await vi.advanceTimersByTimeAsync(3000)
    await expect(done).resolves.toEqual({ status: 'ready', revision: 3 })
    expect(fetchForm).toHaveBeenCalledTimes(2)
  })

  it('gives the wait up like a turn that never ended, and stops when asked', async () => {
    vi.useFakeTimers()
    const forever = vi.fn(() => Promise.resolve({ status: 'generating' }))
    const late = waitWhileGenerating(forever, { interval: 3000, timeout: 9000 })
    const caught = late.catch(cause => cause)
    await vi.advanceTimersByTimeAsync(9000)
    expect(await caught).toMatchObject({ status: 0 })

    const controller = new AbortController()
    const stopped = waitWhileGenerating(forever, { signal: controller.signal, interval: 3000, timeout: 90000 }).catch(cause => cause)
    await vi.advanceTimersByTimeAsync(1000)
    controller.abort()
    expect((await stopped)?.name).toBe('AbortError')
  })
})

describe('asksBeforeSwitch', () => {
  it('asks about a written form not yet saved, even when its last change failed', () => {
    expect(asksBeforeSwitch('gen-1', 'idle')).toBe(true)
    expect(asksBeforeSwitch('gen-1', 'error')).toBe(true)
    expect(asksBeforeSwitch('gen-1', 'saving')).toBe(true)
  })

  it('switches at once with no form yet, or once it is in the library', () => {
    expect(asksBeforeSwitch(null, 'idle')).toBe(false)
    expect(asksBeforeSwitch('', 'idle')).toBe(false)
    expect(asksBeforeSwitch('gen-1', 'saved')).toBe(false)
  })
})
