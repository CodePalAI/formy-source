// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { createSSRApp, h, nextTick, onBeforeMount, onMounted, reactive, vModelCheckbox, vModelText, withDirectives } from 'vue'
import { renderToString } from 'vue/server-renderer'
import {
  KEPT_ANSWERS_KEY,
  KEPT_FOR_MS,
  hasKeptAnswers,
  keepTypedAnswers,
  takeKeptAnswers,
  typedAnswersFor,
  typedAnswersIn,
  typedValueOf,
} from '~/lib/forms/typed-before-load.js'
import { adoptTypedAnswers, answersBeforeAdopting } from '~/lib/forms/adopt-typed-answers.js'
import smsConsentLabels from '~/data/forms/sms-consent-labels.json'

/**
 * A respondent on a slow network types into the server-rendered form while its
 * code loads. Hydration, the chunk recovery's reload and the error page each
 * used to throw that typing away (FORMY-PHP-35: one field typed 0.6s before the
 * error page replaced the form).
 */

const PATH = '/forms/legal-intake'
const NAME = 'b071e0a2-34be-419f-9347-e0a0d02da10a'
const EMAIL = '34e4f21f-bd58-4633-9d1f-0b7ea86214fc'
const AGREE = '4b579880-294a-4154-b3c0-418ad1607a5e'
const NOTES = '8f2b44c8-68c5-4d57-8783-a3e55c09f822'
const PREFILLED = 'e40334a5-0684-4f2f-bd75-b328604482d0'

/** The public form as the server renders it, on an auto-save form or not. */
function renderServerForm({ keepsAnswers = true } = {}) {
  document.body.innerHTML = `
    <form method="dialog" ${keepsAnswers ? 'data-keeps-answers=""' : ''}>
      <input id="${NAME}" name="${NAME}" type="text">
      <input id="${EMAIL}" name="${EMAIL}" type="email">
      <input id="${PREFILLED}" name="${PREFILLED}" type="text" value="from-the-link">
      <textarea id="${NOTES}" name="${NOTES}"></textarea>
      <input id="${AGREE}" name="${AGREE}" type="checkbox" value="false">
      <input name="secret" type="password">
      <input name="token" type="hidden" value="x">
      <input name="choice" type="radio" value="a">
      <input name="choice" type="radio" value="b">
      <input name="locked" type="text" disabled>
    </form>`
  return document.querySelector('form') as HTMLFormElement
}

/** What a person does to the page before its code has arrived. */
function type(name: string, value: string) {
  ;(document.getElementsByName(name)[0] as HTMLInputElement).value = value
}
function tick(name: string) {
  ;(document.getElementsByName(name)[0] as HTMLInputElement).checked = true
}

const properties = [
  { id: NAME, type: 'text' },
  { id: EMAIL, type: 'email' },
  { id: NOTES, type: 'text', multi_lines: true },
  { id: AGREE, type: 'checkbox', name: 'אני מאשר/ת' },
  { id: PREFILLED, type: 'text' },
]

beforeEach(() => {
  sessionStorage.clear()
  document.body.innerHTML = ''
})

describe('reading what was typed', () => {
  it('reads only what the person changed from the server-rendered form', () => {
    const form = renderServerForm()
    type(NAME, 'דנה כהן')
    type(NOTES, 'שורה ראשונה\nשורה שנייה')
    tick(AGREE)

    expect(typedAnswersIn(form)).toEqual({
      [NAME]: 'דנה כהן',
      [NOTES]: 'שורה ראשונה\nשורה שנייה',
      [AGREE]: true,
    })
  })

  it('leaves a prefilled value alone until the person edits it, and keeps an edit that empties it', () => {
    const form = renderServerForm()
    expect(typedAnswersIn(form)).toEqual({})
    type(PREFILLED, '')
    expect(typedAnswersIn(form)).toEqual({ [PREFILLED]: '' })
  })

  it('never reads a password, a hidden value, a radio group or a disabled field', () => {
    const form = renderServerForm()
    type('secret', 'hunter2')
    ;(document.getElementsByName('token')[0] as HTMLInputElement).value = 'changed'
    ;(document.getElementsByName('choice')[1] as HTMLInputElement).checked = true
    type('locked', 'x')

    expect(typedAnswersIn(form)).toEqual({})
  })

  it('reads a field by its id for the form that hydrates', () => {
    renderServerForm()
    type(EMAIL, 'dana@example.com')

    expect(typedAnswersFor(properties)).toEqual({ [EMAIL]: 'dana@example.com' })
  })

  it('caps a runaway value', () => {
    const form = renderServerForm()
    type(NOTES, 'א'.repeat(25_000))
    expect((typedAnswersIn(form)[NOTES] as string).length).toBe(20_000)
  })

  it('has nothing to read without a control', () => {
    expect(typedValueOf(null)).toBeUndefined()
    expect(typedAnswersIn(null)).toEqual({})
    expect(typedAnswersFor(properties, {} as Document)).toEqual({})
  })
})

describe('keeping what was typed when the page is reloaded or given up on', () => {
  it('keeps it in this tab for the same page', () => {
    renderServerForm()
    type(NAME, 'דנה כהן')

    expect(keepTypedAnswers({ path: PATH })).toBe(true)
    expect(JSON.parse(sessionStorage.getItem(KEPT_ANSWERS_KEY) as string)).toMatchObject({
      path: PATH,
      answers: { [NAME]: 'דנה כהן' },
    })
    expect(hasKeptAnswers({ path: PATH })).toBe(true)
    expect(hasKeptAnswers({ path: '/forms/other' })).toBe(false)
    expect(localStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
  })

  it('keeps nothing on a form whose owner did not turn on auto-save', () => {
    renderServerForm({ keepsAnswers: false })
    type(NAME, 'דנה כהן')

    expect(keepTypedAnswers({ path: PATH })).toBe(false)
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
  })

  it('writes nothing when nothing was typed', () => {
    renderServerForm()
    expect(keepTypedAnswers({ path: PATH })).toBe(false)
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
  })

  it('adds what the reloaded copy got typed into to what the first copy kept', () => {
    renderServerForm()
    type(NAME, 'דנה')
    type(EMAIL, 'old@example.com')
    keepTypedAnswers({ path: PATH, now: 1_000 })

    // The reload: the server's empty form again, typed into before it failed too.
    renderServerForm()
    type(EMAIL, 'dana@example.com')
    expect(keepTypedAnswers({ path: PATH, now: 5_000 })).toBe(true)

    expect(takeKeptAnswers({ path: PATH, now: 6_000 })).toEqual({
      [NAME]: 'דנה',
      [EMAIL]: 'dana@example.com',
    })
  })

  it('still reports earlier kept answers when the failing copy got no typing', () => {
    renderServerForm()
    type(NAME, 'דנה')
    keepTypedAnswers({ path: PATH, now: 1_000 })

    renderServerForm()
    expect(keepTypedAnswers({ path: PATH, now: 2_000 })).toBe(true)
  })

  it('does not merge answers kept for another page or too long ago', () => {
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: '/forms/other', at: 1_000, answers: { a: 'x' } }))
    renderServerForm()
    type(NAME, 'דנה')
    keepTypedAnswers({ path: PATH, now: 2_000 })
    expect(takeKeptAnswers({ path: PATH, now: 2_000 })).toEqual({ [NAME]: 'דנה' })

    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: PATH, at: 1_000, answers: { a: 'x' } }))
    keepTypedAnswers({ path: PATH, now: 1_000 + KEPT_FOR_MS })
    expect(takeKeptAnswers({ path: PATH, now: 1_000 + KEPT_FOR_MS })).toEqual({ [NAME]: 'דנה' })
  })

  it('survives storage it cannot use', () => {
    renderServerForm()
    type(NAME, 'דנה')
    const broken = {
      getItem: () => { throw new Error('SecurityError') },
      setItem: () => { throw new Error('QuotaExceededError') },
      removeItem: () => { throw new Error('SecurityError') },
    } as unknown as Storage

    expect(keepTypedAnswers({ path: PATH, storage: broken })).toBe(false)
    expect(hasKeptAnswers({ path: PATH, storage: broken })).toBe(false)
    expect(takeKeptAnswers({ path: PATH, storage: broken })).toEqual({})
    expect(keepTypedAnswers({ path: PATH, storage: null as unknown as Storage })).toBe(false)
  })
})

describe('handing kept answers to the next copy of the page', () => {
  it('hands them over once and forgets them', () => {
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: PATH, at: 1_000, answers: { [NAME]: 'דנה' } }))

    expect(takeKeptAnswers({ path: PATH, now: 2_000 })).toEqual({ [NAME]: 'דנה' })
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
    expect(takeKeptAnswers({ path: PATH, now: 2_000 })).toEqual({})
  })

  it('leaves answers kept for another page where they are', () => {
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: '/forms/other', at: 1_000, answers: { a: 'x' } }))

    expect(takeKeptAnswers({ path: PATH, now: 2_000 })).toEqual({})
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).not.toBeNull()
  })

  it('drops answers older than half an hour instead of handing them over', () => {
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: PATH, at: 1_000, answers: { [NAME]: 'דנה' } }))

    expect(hasKeptAnswers({ path: PATH, now: 1_000 + KEPT_FOR_MS })).toBe(false)
    expect(takeKeptAnswers({ path: PATH, now: 1_000 + KEPT_FOR_MS })).toEqual({})
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
  })

  it('ignores what it cannot read', () => {
    sessionStorage.setItem(KEPT_ANSWERS_KEY, 'not json{{')
    expect(takeKeptAnswers({ path: PATH })).toEqual({})
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path: PATH, at: Date.now(), answers: ['x'] }))
    expect(hasKeptAnswers({ path: PATH })).toBe(false)
  })
})

describe('putting typed answers into the form', () => {
  it('fills the plain fields the form has', () => {
    const form: Record<string, unknown> = { [NAME]: null, [AGREE]: false }
    const adopted = adoptTypedAnswers(properties, form, {
      [NAME]: 'דנה כהן',
      [NOTES]: 'הערה',
      [AGREE]: true,
      'no-such-field': 'x',
    })

    expect(adopted).toEqual([NAME, NOTES, AGREE])
    expect(form).toEqual({ [NAME]: 'דנה כהן', [NOTES]: 'הערה', [AGREE]: true })
  })

  it('takes only answers that plain typing produces for that kind of field', () => {
    const fields = [
      { id: 'select', type: 'select' },
      { id: 'date', type: 'date' },
      { id: 'phone', type: 'phone_number' },
      { id: 'plain-phone', type: 'phone_number', use_simple_text_input: true },
      { id: 'secret', type: 'text', secret_input: true },
      { id: 'masked', type: 'text', input_mask: '999-9999999' },
      { id: 'upload', type: 'url', file_upload: true },
      { id: 'site', type: 'url' },
      { id: 'amount', type: 'number' },
      { id: 'box', type: 'checkbox', name: 'מאשר' },
      { id: 'off', type: 'text', disabled: true },
      { id: 'fixed', type: 'text', readonly: true },
    ]
    const form: Record<string, unknown> = {}
    adoptTypedAnswers(fields, form, {
      select: 'א', date: '2026-11-01', phone: '050', 'plain-phone': '050-1234567', secret: 'x', masked: '123',
      upload: 'x', site: 'formy.co.il', amount: '12.5', box: 'true', off: 'x', fixed: 'x',
    })

    expect(form).toEqual({ 'plain-phone': '050-1234567', site: 'formy.co.il', amount: '12.5' })
  })

  it('asks for consent to messages afresh, as a restored draft does', () => {
    const fields = [
      { id: 'sms', type: 'checkbox', name: smsConsentLabels.he },
      { id: 'terms', type: 'checkbox', name: 'קראתי את התנאים' },
    ]
    const form: Record<string, unknown> = {}
    adoptTypedAnswers(fields, form, { sms: true, terms: true })

    expect(form).toEqual({ terms: true })
  })

  it('leaves a field the respondent typed into again since the answers were taken', () => {
    const form: Record<string, unknown> = { [NAME]: null, [EMAIL]: null }
    const typed = { [NAME]: 'דנה', [EMAIL]: 'dana@example' }
    const before = answersBeforeAdopting(form, typed)
    // While the rest of the page hydrated, the email box took more typing.
    form[EMAIL] = 'dana@example.com'

    expect(adoptTypedAnswers(properties, form, typed, before)).toEqual([NAME])
    expect(form).toEqual({ [NAME]: 'דנה', [EMAIL]: 'dana@example.com' })
  })

  it('does nothing without answers or a form', () => {
    expect(adoptTypedAnswers(properties, null, { [NAME]: 'x' })).toEqual([])
    expect(adoptTypedAnswers(properties, {}, null)).toEqual([])
    expect(answersBeforeAdopting(null, { [NAME]: 'x' })).toEqual({})
  })
})

describe('a form whose code failed twice, then loaded', () => {
  it('ends up with everything the person typed across all three copies', () => {
    // Copy 1 fails; the recovery keeps the typing and reloads.
    renderServerForm()
    type(NAME, 'דנה כהן')
    keepTypedAnswers({ path: PATH, now: 1_000 })

    // Copy 2 fails as well; the error page is about to replace the form.
    renderServerForm()
    type(EMAIL, 'dana@example.com')
    keepTypedAnswers({ path: PATH, now: 20_000 })
    expect(hasKeptAnswers({ path: PATH, now: 20_000 })).toBe(true)

    // Copy 3, after "Load again", hydrates. The person ticked the box first.
    renderServerForm()
    tick(AGREE)
    const form: Record<string, unknown> = {}
    adoptTypedAnswers(properties, form, {
      ...takeKeptAnswers({ path: PATH, now: 60_000 }),
      ...typedAnswersFor(properties),
    })

    expect(form).toEqual({ [NAME]: 'דנה כהן', [EMAIL]: 'dana@example.com', [AGREE]: true })
    expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
  })
})

describe('hydrating a form that was typed into', () => {
  /** Public form fields the way the renderer binds them: v-model on native controls. */
  const publicForm = ({ adopt }: { adopt: boolean }) => {
    const form = reactive<Record<string, unknown>>({ [NAME]: null, [EMAIL]: null, [AGREE]: false })
    const control = (id: string, type: string, directive: typeof vModelText | typeof vModelCheckbox) =>
      withDirectives(
        h('input', { id, name: id, type, 'onUpdate:modelValue': (v: unknown) => { form[id] = v } }),
        [[directive, form[id]]],
      )
    const app = createSSRApp({
      setup() {
        // OpenCompleteForm's order: read the fields before hydration, adopt once mounted.
        let typed: Record<string, unknown> = {}
        let before: Record<string, unknown> = {}
        if (adopt) {
          onBeforeMount(() => {
            typed = typedAnswersFor(properties)
            before = answersBeforeAdopting(form, typed)
          })
          onMounted(() => adoptTypedAnswers(properties, form, typed, before))
        }
        return () => h('form', { 'data-keeps-answers': '' }, [
          control(NAME, 'text', vModelText),
          control(EMAIL, 'email', vModelText),
          control(AGREE, 'checkbox', vModelCheckbox),
        ])
      },
    })
    app.config.warnHandler = () => {}
    return { app, form }
  }

  const serverRenderedAndTypedInto = async () => {
    const container = document.createElement('div')
    container.innerHTML = await renderToString(publicForm({ adopt: false }).app)
    document.body.append(container)
    type(NAME, 'דנה כהן')
    type(EMAIL, 'dana@example.com')
    tick(AGREE)
    return container
  }

  const field = (name: string) => document.getElementsByName(name)[0] as HTMLInputElement

  it('loses an email and a ticked box when the form state is not told about them (the bug)', async () => {
    const container = await serverRenderedAndTypedInto()
    const { app, form } = publicForm({ adopt: false })
    app.mount(container)

    // Vue 3.5 adopts typing into a plain text box or text area on its own...
    expect(field(NAME).value).toBe('דנה כהן')
    expect(form[NAME]).toBe('דנה כהן')
    // ...but writes its state over every other control.
    expect(field(EMAIL).value).toBe('')
    expect(field(AGREE).checked).toBe(false)
    expect(form[EMAIL]).toBeNull()
    expect(form[AGREE]).toBe(false)
  })

  it('keeps all of it, in the fields and in the answers, when the form adopts it first', async () => {
    const container = await serverRenderedAndTypedInto()
    const { app, form } = publicForm({ adopt: true })
    app.mount(container)
    await nextTick()

    expect(field(NAME).value).toBe('דנה כהן')
    expect(field(EMAIL).value).toBe('dana@example.com')
    expect(field(AGREE).checked).toBe(true)
    expect(form).toEqual({ [NAME]: 'דנה כהן', [EMAIL]: 'dana@example.com', [AGREE]: true })
  })
})
