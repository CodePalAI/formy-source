import { describe, expect, it } from 'vitest'
import {
  emptyRow,
  initialAnswers,
  isFieldVisible,
  normalizeFields,
  orderedErrorKeys,
  sanitizeStaticHtml,
  serverErrorKey,
  shapeAnswers,
  signOffBody,
  signOffNeeds,
  validateAnswers,
  validateField,
  validateSignOff,
  visibleFields,
} from '~/lib/employees/fields.js'

const form = normalizeFields([
  { id: 'intro', type: 'nf-text', name: '', content: '<p>שלום</p>' },
  { id: 'name', type: 'text', name: 'שם מלא', required: true },
  { id: 'phone', type: 'phone_number', name: 'טלפון' },
  { id: 'mail', type: 'email', name: 'אימייל' },
  { id: 'born', type: 'date', name: 'תאריך לידה' },
  { id: 'kids_count', type: 'number', name: 'מספר ילדים' },
  { id: 'married', type: 'select', name: 'מצב משפחתי', required: true, select: { options: [{ id: 'o1', name: 'נשוי/אה' }, { id: 'o2', name: 'רווק/ה' }] } },
  { id: 'spouse', type: 'text', name: 'שם בן/בת הזוג', required: true, visible_when: { field: 'married', equals: 'נשוי/אה' } },
  { id: 'spouse_works', type: 'checkbox', name: 'בן/בת הזוג עובד/ת', visible_when: { field: 'spouse', equals: 'דנה' } },
  {
    id: 'kids',
    type: 'repeater',
    name: 'ילדים',
    repeater: {
      min_entries: 1,
      max_entries: 2,
      fields: [
        { id: 'kid_name', type: 'text', name: 'שם', required: true },
        { id: 'kid_born', type: 'date', name: 'תאריך לידה' },
        { id: 'nested', type: 'repeater', name: 'x', repeater: { fields: [{ id: 'a', type: 'text' }] } },
      ],
    },
  },
  { id: 'declare', type: 'checkbox', name: 'אני מצהיר/ה', required: true },
  { id: 'sig', type: 'signature', name: 'חתימה' },
  { id: 'upload', type: 'files', name: 'קובץ' },
  { id: 'rating', type: 'rating', name: 'דירוג' },
])

describe('normalizeFields', () => {
  it('drops signatures, file inputs and nested repeaters, and shows unknown types as text', () => {
    const ids = form.map(field => field.id)
    expect(ids).not.toContain('sig')
    expect(ids).not.toContain('upload')
    expect(form.find(field => field.id === 'rating')?.type).toBe('text')
    const kids = form.find(field => field.id === 'kids')
    expect(kids?.fields.map((field: { id: string }) => field.id)).toEqual(['kid_name', 'kid_born'])
    expect(kids?.min_entries).toBe(1)
    expect(kids?.max_entries).toBe(2)
  })

  it('reads select options and never marks a text block required', () => {
    const married = form.find(field => field.id === 'married')
    expect(married?.options).toEqual([{ id: 'o1', name: 'נשוי/אה' }, { id: 'o2', name: 'רווק/ה' }])
    expect(normalizeFields([{ id: 't', type: 'nf-text', required: true }])[0].required).toBe(false)
  })

  it('drops a select with no options and duplicate ids', () => {
    expect(normalizeFields([{ id: 's', type: 'select', select: { options: [] } }])).toEqual([])
    expect(normalizeFields([{ id: 'a', type: 'text' }, { id: 'a', type: 'email' }])).toHaveLength(1)
  })
})

describe('visible_when', () => {
  it('shows a field only when its controller has the expected answer', () => {
    const spouse = form.find(field => field.id === 'spouse')
    expect(isFieldVisible(spouse, { married: 'רווק/ה' })).toBe(false)
    expect(isFieldVisible(spouse, { married: 'נשוי/אה' })).toBe(true)
  })

  it('hides a chain when its first link is hidden', () => {
    const answers = { married: 'רווק/ה', spouse: 'דנה' }
    expect(visibleFields(form, answers).map(field => field.id)).not.toContain('spouse_works')
    expect(visibleFields(form, { ...answers, married: 'נשוי/אה' }).map(field => field.id)).toContain('spouse_works')
  })

  it('matches booleans loosely and arrays by membership', () => {
    const fields = normalizeFields([
      { id: 'flag', type: 'checkbox', name: 'x' },
      { id: 'tags', type: 'select', name: 'y', multiple: true, select: { options: ['א', 'ב'] } },
      { id: 'a', type: 'text', visible_when: { field: 'flag', equals: true } },
      { id: 'b', type: 'text', visible_when: { field: 'tags', equals: 'ב' } },
    ])
    expect(visibleFields(fields, { flag: true, tags: ['ב'] }).map(field => field.id)).toEqual(['flag', 'tags', 'a', 'b'])
    expect(visibleFields(fields, { flag: false, tags: ['א'] }).map(field => field.id)).toEqual(['flag', 'tags'])
  })
})

describe('validation', () => {
  it('requires visible required fields only', () => {
    const errors = validateAnswers(form, { married: 'רווק/ה', kids: [{ kid_name: 'נועה' }], declare: true })
    expect(errors).toEqual({ name: 'required' })
  })

  it('checks formats, repeater rows and declarations', () => {
    const errors = validateAnswers(form, {
      name: 'דנה',
      phone: '12',
      mail: 'not-mail',
      born: '2026-02-30',
      kids_count: 'שלוש',
      married: 'נשוי/אה',
      kids: [{ kid_name: '' }, { kid_name: 'א' }, { kid_name: 'ב' }],
      declare: false,
    })
    expect(errors).toEqual({
      phone: 'phone',
      mail: 'email',
      born: 'date',
      kids_count: 'number',
      spouse: 'required',
      kids: 'max_entries',
      'kids.0.kid_name': 'required',
      declare: 'required',
    })
  })

  it('accepts Israeli and international phone numbers', () => {
    const phone = { id: 'p', type: 'phone_number', required: true }
    expect(validateField(phone, '050-123-4567')).toBeNull()
    expect(validateField(phone, '+972 50 123 4567')).toBeNull()
    expect(validateField(phone, '')).toBe('required')
  })

  it('counts repeater rows against the minimum', () => {
    const kids = form.find(field => field.id === 'kids')
    expect(validateField(kids, [])).toBe('min_entries')
    expect(validateField({ ...kids, required: true }, [])).toBe('required')
  })

  it('orders error keys as the fields appear', () => {
    expect(orderedErrorKeys(form, { declare: 'required', 'kids.1.kid_name': 'required', name: 'required', 'kids.0.kid_born': 'date' }))
      .toEqual(['name', 'kids.0.kid_born', 'kids.1.kid_name', 'declare'])
    expect(serverErrorKey('answers.kids.0.kid_name')).toBe('kids.0.kid_name')
  })
})

describe('shapeAnswers', () => {
  it('sends visible inputs only, trimmed and typed', () => {
    const shaped = shapeAnswers(form, {
      name: '  דנה כהן ',
      phone: '',
      kids_count: '2,5',
      married: 'o2',
      spouse: 'should be dropped',
      kids: [{ kid_name: ' נועה ', kid_born: '2020-01-01', stray: 'x' }],
      declare: 'true',
      rating: 5,
      intro: 'never',
    })
    expect(shaped).toEqual({
      name: 'דנה כהן',
      phone: null,
      mail: null,
      born: null,
      kids_count: '2.5',
      married: 'רווק/ה',
      kids: [{ kid_name: 'נועה', kid_born: '2020-01-01' }],
      declare: true,
      rating: '5',
    })
  })

  it('keeps several choices as option names', () => {
    const fields = normalizeFields([{ id: 't', type: 'select', multiple: true, select: { options: [{ id: '1', name: 'א' }, { id: '2', name: 'ב' }] } }])
    expect(shapeAnswers(fields, { t: ['2', 'א', 'א', 'zz'] })).toEqual({ t: ['ב', 'א'] })
  })
})

describe('initialAnswers', () => {
  it('reads a draft, or a submitted item wrapped in { answers }', () => {
    expect(initialAnswers(form, null, { answers: { name: 'דנה', declare: true } })).toMatchObject({ name: 'דנה', declare: true, married: null })
    expect(initialAnswers(form, { name: 'נועה' })).toMatchObject({ name: 'נועה' })
  })

  it('opens a repeater with its minimum rows', () => {
    expect(initialAnswers(form, {}).kids).toEqual([{ kid_name: '', kid_born: '' }])
    expect(emptyRow(form.find(field => field.id === 'kids'))).toEqual({ kid_name: '', kid_born: '' })
  })
})

describe('sign-off', () => {
  it('asks for a tick and/or a drawing by the station mode and consent text', () => {
    expect(signOffNeeds('none', '')).toEqual({ confirm: false, signature: false })
    expect(signOffNeeds('none', 'אני מאשר/ת')).toEqual({ confirm: true, signature: false })
    expect(signOffNeeds('draw', null)).toEqual({ confirm: false, signature: true })
  })

  it('validates and shapes only what was asked', () => {
    const needs = { confirm: true, signature: true }
    expect(validateSignOff(needs, {})).toEqual({ confirmed: 'confirm', signature: 'signature' })
    expect(validateSignOff(needs, { confirmed: true, signature: 'data:image/png;base64,AA' })).toEqual({})
    expect(signOffBody({ confirm: false, signature: false }, { confirmed: true, signature: 'x' })).toEqual({})
    expect(signOffBody(needs, { confirmed: true, signature: 'data:image/png;base64,AA' }))
      .toEqual({ confirmed: true, signature: 'data:image/png;base64,AA' })
  })
})

describe('sanitizeStaticHtml', () => {
  it('keeps paragraphs, emphasis and lists without attributes', () => {
    expect(sanitizeStaticHtml('<p class="x" onclick="evil()">שלום <b>לך</b></p><ul><li>א</li></ul>'))
      .toBe('<p>שלום <strong>לך</strong></p><ul><li>א</li></ul>')
  })

  it('removes scripts, links and styles, and closes what is left open', () => {
    expect(sanitizeStaticHtml('<script>alert(1)</script><a href="javascript:x">קישור</a><p>פתוח<br/>'))
      .toBe('קישור<p>פתוח<br></p>')
    expect(sanitizeStaticHtml('<img src=x onerror=alert(1)>a < b & c')).toBe('a &lt; b &amp; c')
  })
})
