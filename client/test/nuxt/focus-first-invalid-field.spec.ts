// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { focusFirstInvalidField, findFirstInvalidField } from '~/lib/forms/focusFirstInvalidField.js'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * A failed submit has to put the respondent on the field they need to fix.
 * Scrolling alone leaves anyone using a keyboard or a screen reader stranded.
 */
describe('focusFirstInvalidField', () => {
  let scrollTo

  const render = (html) => {
    document.body.innerHTML = `<div class="form-group">${html}</div>`
    return document.body
  }

  beforeEach(() => {
    scrollTo = vi.fn()
    window.scrollTo = scrollTo
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  afterEach(() => { document.body.innerHTML = '' })

  it('focuses the control the respondent has to correct', () => {
    render('<input id="ok"><input id="bad" aria-invalid="true">')

    expect(focusFirstInvalidField()).toBe(true)
    expect(document.activeElement.id).toBe('bad')
  })

  it('takes the first one, so the respondent works top down', () => {
    render('<input id="first" aria-invalid="true"><input id="second" aria-invalid="true">')

    focusFirstInvalidField()

    expect(document.activeElement.id).toBe('first')
  })

  it('reaches into groups, which hold the state but cannot take focus', () => {
    // Radios, matrices and the upload dropzone mark a container invalid.
    render('<div role="radiogroup" aria-invalid="true"><input id="choice" type="radio"></div>')

    focusFirstInvalidField()

    expect(document.activeElement.id).toBe('choice')
  })

  it('skips a control the respondent cannot type into', () => {
    render('<div role="radiogroup" aria-invalid="true"><input id="off" disabled><input id="on"></div>')

    focusFirstInvalidField()

    expect(document.activeElement.id).toBe('on')
  })

  it('scrolls to the label, so the question is on screen and not just the box', () => {
    render('<label for="bad">שם מלא</label><input id="bad" aria-invalid="true">')
    const label = document.querySelector('label')
    label.getBoundingClientRect = () => ({ top: 900 })

    focusFirstInvalidField({ headerOffset: 60 })

    expect(scrollTo).toHaveBeenCalledWith({ top: 840, behavior: 'smooth' })
  })

  it('never scrolls above the top of the page', () => {
    render('<input id="bad" aria-invalid="true">')
    document.getElementById('bad').getBoundingClientRect = () => ({ top: 10 })

    focusFirstInvalidField({ headerOffset: 60 })

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  })

  it('reports back when nothing is invalid, so the caller can fall back', () => {
    // Captchas, payment failures and whole-form refusals mark no field.
    render('<input id="fine"><p class="has-error">שגיאה</p>')

    expect(focusFirstInvalidField()).toBe(false)
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('ignores invalid controls outside the form', () => {
    document.body.innerHTML = '<input id="elsewhere" aria-invalid="true"><div class="form-group"></div>'

    expect(findFirstInvalidField()).toBeNull()
  })

  it('still scrolls when the invalid element has nothing focusable in it', () => {
    render('<div role="group" aria-invalid="true" id="empty"></div>')
    document.getElementById('empty').getBoundingClientRect = () => ({ top: 300 })

    expect(focusFirstInvalidField({ headerOffset: 60 })).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 240, behavior: 'smooth' })
  })

  it('does not let the browser fight the offset scroll', () => {
    render('<input id="bad" aria-invalid="true">')
    const input = document.getElementById('bad')
    const focus = vi.spyOn(input, 'focus')

    focusFirstInvalidField()

    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })
})

describe('inside something that scrolls on its own', () => {
  it('supports settings forms without respondent field wrappers and honors reduced motion', () => {
    const root = document.createElement('form')
    root.innerHTML = '<input id="data.title" aria-invalid="true">'
    document.body.append(root)
    const input = root.querySelector('input')!
    input.scrollIntoView = vi.fn()
    const view = {
      scrollY: 0,
      scrollTo: vi.fn(),
      matchMedia: vi.fn(() => ({ matches: true })),
    }

    expect(focusFirstInvalidField({ root, view })).toBe(false)
    expect(focusFirstInvalidField({ root, view, fieldScope: null })).toBe(true)
    expect(document.activeElement).toBe(input)
    expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' })
    expect(view.scrollTo).not.toHaveBeenCalled()
    root.remove()
  })

  it('reveals the field through its own scroller instead of moving the page', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <div class="form-group">
        <label for="a">שם</label>
        <input id="a" aria-invalid="true" />
      </div>`
    document.body.appendChild(root)

    const scrollIntoView = vi.fn()
    root.querySelector('label')!.scrollIntoView = scrollIntoView
    const view = { scrollY: 0, scrollTo: vi.fn() }

    expect(focusFirstInvalidField({ root, view })).toBe(true)

    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' })
    // The page is locked behind a modal; scrolling it would move nothing.
    expect(view.scrollTo).not.toHaveBeenCalled()
    expect(document.activeElement?.id).toBe('a')

    root.remove()
  })

  it('still offsets against the sticky header on the page itself', () => {
    document.body.innerHTML = `
      <div class="form-group">
        <label for="b">דוא״ל</label>
        <input id="b" aria-invalid="true" />
      </div>`
    const view = { scrollY: 0, scrollTo: vi.fn() }

    expect(focusFirstInvalidField({ view })).toBe(true)
    expect(view.scrollTo).toHaveBeenCalled()
  })
})

describe('the edit-submission modal', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'components/open/components/EditSubmissionModal.vue'),
    'utf8',
  )

  it('puts the server answer back onto the fields, not only in a toast', () => {
    expect(source).toContain('formManager.form.errors.set(error.data.errors)')
  })

  it('clears the previous attempt so corrected fields stop showing red', () => {
    expect(source).toContain('formManager.form.errors.clear()')
  })

  it('takes the owner to the field, scoped to the modal that scrolls', () => {
    expect(source).toMatch(/focusFirstInvalidField\(\{\s*root: bodyRef\.value/)
  })
})

describe('a rich text answer', () => {
  it('takes focus even though it is not a control', () => {
    // Quill edits into a contenteditable. It accepts focus, but it is not an
    // input, so without it in the focusable set the respondent was carried to
    // the field and then left standing next to it.
    document.body.innerHTML = `
      <div class="form-group">
        <label for="notes">הערות</label>
        <div class="quilly-editor">
          <div class="ql-editor" contenteditable="true" role="textbox"
               aria-invalid="true" aria-describedby="notes-error"></div>
        </div>
      </div>`
    const editable = document.querySelector('.ql-editor') as HTMLElement
    editable.focus = vi.fn()

    expect(focusFirstInvalidField({ view: { scrollY: 0, scrollTo: vi.fn() } })).toBe(true)
    expect(editable.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('is not sent to an editor that has been switched off', () => {
    document.body.innerHTML = `
      <div class="form-group">
        <div class="ql-editor" contenteditable="false" aria-invalid="true"></div>
      </div>`
    const editable = document.querySelector('.ql-editor') as HTMLElement
    editable.focus = vi.fn()

    focusFirstInvalidField({ view: { scrollY: 0, scrollTo: vi.fn() } })
    expect(editable.focus).not.toHaveBeenCalled()
  })
})

describe('naming a rich text answer', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'components/forms/heavy/RichTextAreaInput.client.vue'),
    'utf8',
  )

  it('points the editable at the label, because `for` cannot reach it', () => {
    // Quill's container carries the id, and a <div> is not labelable -- so the
    // question never reached the editor a screen reader stops on.
    expect(source).toContain("root.setAttribute('aria-labelledby', labelId.value)")
  })

  it('says what it is and that it is required', () => {
    expect(source).toContain("root.setAttribute('role', 'textbox')")
    expect(source).toContain("root.setAttribute('aria-multiline', 'true')")
    expect(source).toContain("root.setAttribute('aria-required', 'true')")
  })

  it('revisits every editor when the error arrives after it was built', () => {
    expect(source).toMatch(/watch\(\[ariaInvalid, ariaDescribedBy\]/)
    expect(source).toContain('quillRoots.forEach')
  })

  it('is given a label id to point at', () => {
    const label = readFileSync(
      resolve(process.cwd(), 'components/forms/core/components/InputLabel.vue'),
      'utf8',
    )
    expect(label).toContain('`${nativeFor}-label`')
  })
})
