// @vitest-environment jsdom
//
// Where the author is working, as the builder's live fill decides it.
//
// The PDF mirror only copies values across when the author is filling the web
// preview in. It has to, because the preview's form manager writes to its own
// data on its own — a prefill re-stamped when its configuration changes in the
// sidebar, a computed field re-derived when its formula changes, a structure
// rebuilt on a presentation-style switch — and by the time a change reaches the
// mirror those are indistinguishable from a keystroke.
//
// The real subtlety is that select popovers and date pickers render their
// content in a layer teleported to <body>, so the option the author picks is
// nowhere near the preview in the DOM. This exercises the actual function from
// the SFC against real DOM trees rather than asserting on its source.

import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/form-components/FormEditorPreview.vue'),
  'utf8',
)

function extractFunction(name: string): string {
  const start = source.indexOf(`function ${name}(`)
  if (start === -1) throw new Error(`${name}() not found in FormEditorPreview.vue`)
  let depth = 0
  for (let i = source.indexOf('{', source.indexOf(')', start)); i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) return source.slice(start, i + 1)
    }
  }
  throw new Error(`${name}() is unbalanced in FormEditorPreview.vue`)
}

/** Lift a top-level `const NAME = ...` declaration, up to its terminating newline-const/newline-function. */
function extractConst(name: string): string {
  const start = source.indexOf(`const ${name} =`)
  if (start === -1) throw new Error(`${name} not found in FormEditorPreview.vue`)
  const end = source.indexOf('\n\n', start)
  if (end === -1) throw new Error(`${name} is unterminated in FormEditorPreview.vue`)
  return source.slice(start, end)
}

type Calls = { user: number, related: number, foreign: number }

function buildFillInput() {
  const calls: Calls = { user: 0, related: 0, foreign: 0 }
  // eslint-disable-next-line no-new-func
  const factory = new Function('liveFill', [
    extractConst('EDITOR_AFFORDANCE'),
    extractFunction('eventElement'),
    extractFunction('noteFillInput'),
    extractFunction('noteFileDrop'),
    'return { noteFillInput, noteFileDrop }',
  ].join('\n'))
  return { ...factory(recorder(calls)), calls }
}

/**
 * Both handlers in the component drive one engagement. This models it as the
 * composable really behaves — `noteRelatedInput` refreshes but never creates —
 * so a sequence can be asserted on its outcome rather than on a call trace.
 */
function buildPreviewSurface() {
  const state = { engaged: false }
  const liveFill = {
    noteUserInput: () => { state.engaged = true },
    noteRelatedInput: () => {},
    noteForeignInput: () => { state.engaged = false },
  }
  // eslint-disable-next-line no-new-func
  const factory = new Function('previewStage', 'liveFill', [
    extractConst('EDITOR_AFFORDANCE'),
    extractConst('RESPONDENT_CONTROL'),
    extractConst('INERT_KEYS'),
    extractFunction('eventElement'),
    extractFunction('canKeyEnterValue'),
    extractFunction('classifyInteraction'),
    extractFunction('noteFillInput'),
    'return { classifyInteraction, noteFillInput }',
  ].join('\n'))
  const stage = document.querySelector('.editor-preview-stage')
  return { ...factory({ value: stage }, liveFill), state }
}

function recorder(calls: Calls) {
  return {
    noteUserInput: () => { calls.user++ },
    noteRelatedInput: () => { calls.related++ },
    noteForeignInput: () => { calls.foreign++ },
  }
}

function buildClassifier(stage: Element | null) {
  const calls: Calls = { user: 0, related: 0, foreign: 0 }
  const liveFill = recorder(calls)
  // eslint-disable-next-line no-new-func
  const factory = new Function(
    'previewStage',
    'liveFill',
    [
      extractConst('EDITOR_AFFORDANCE'),
      extractConst('RESPONDENT_CONTROL'),
      extractConst('INERT_KEYS'),
      extractFunction('eventElement'),
      extractFunction('canKeyEnterValue'),
      extractFunction('classifyInteraction'),
      'return classifyInteraction',
    ].join('\n'),
  )
  const classify = factory({ value: stage }, liveFill)
  return { classify, calls }
}

/**
 * The editor as it really is.
 *
 * The web preview is not a respondent-only surface: in `FormMode.PREVIEW` the
 * strategy turns on `allowDragging` and `showAdminControls`
 * (`lib/forms/FormModeStrategy.js`), so every field in the preview also carries
 * the builder's own toolbar and drag handle, and the field wrapper itself is
 * click-to-select and double-click-to-configure. This mirrors that markup from
 * `components/open/forms/OpenFormField.vue`, including a custom widget with the
 * ARIA roles the real ones use.
 *
 * Floating layers are appended as body-level siblings, which is where Reka's
 * Teleport puts them.
 */
function buildEditor() {
  document.body.innerHTML = `
    <div id="__nuxt">
      <div class="editor-shell">
        <aside class="field-sidebar">
          <input id="prefill-input">
        </aside>
        <div class="editor-preview-stage">
          <form>
            <div class="nffield-wrap" id="field-wrap">
              <div class="nffield-toolbar">
                <button class="nffield-action" id="delete-field"><svg id="delete-icon"></svg></button>
              </div>
              <div class="nffield-drag"><div class="handle" id="drag-handle"><svg id="drag-icon"></svg></div></div>
              <label id="field-label" for="preview-name">שם מלא</label>
              <p id="field-help">כפי שמופיע בתעודת הזהות</p>
              <input id="preview-name">
            </div>
            <div class="nffield-wrap">
              <div role="radiogroup">
                <div role="radio" tabindex="0" id="scale-3"><span id="scale-3-text">3</span></div>
              </div>
            </div>
            <button id="submit-form" type="submit">שליחה</button>
          </form>
        </div>
      </div>
    </div>
  `
  return {
    stage: document.querySelector('.editor-preview-stage')!,
    previewInput: document.getElementById('preview-name')!,
    sidebarInput: document.getElementById('prefill-input')!,
  }
}

function floatingLayer(html: string) {
  const layer = document.createElement('div')
  layer.setAttribute('data-reka-popper-content-wrapper', '')
  layer.innerHTML = html
  document.body.appendChild(layer)
  return layer
}

function fire(classify: (e: Event) => void, target: EventTarget) {
  const event = new MouseEvent('pointerdown', { bubbles: true })
  Object.defineProperty(event, 'target', { value: target })
  classify(event)
}

function press(classify: (e: Event) => void, target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, ...init })
  Object.defineProperty(event, 'target', { value: target })
  classify(event)
}

function at(id: string) {
  const el = document.getElementById(id)
  if (!el) throw new Error(`#${id} missing from the fixture`)
  return el
}

describe('classifyInteraction', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  describe('filling the preview in', () => {
    it('counts typing into a field', () => {
      const { stage, previewInput } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, previewInput)

      expect(calls).toEqual({ user: 1, related: 0, foreign: 0 })
    })

    it('counts a custom widget built from ARIA roles', () => {
      // Scale, matrix, rating and choice options are all divs carrying an
      // interactive role and a tabindex rather than native inputs.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('scale-3'))

      expect(calls.user).toBe(1)
    })

    it('counts a click on the text inside such a widget', () => {
      // The pointer lands on the label span, not on the element carrying the
      // role, so the control has to be looked for upwards.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('scale-3-text'))

      expect(calls.user).toBe(1)
    })

    it('counts the form\'s own buttons', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('submit-form'))

      expect(calls.user).toBe(1)
    })
  })

  describe('authoring the form', () => {
    // The preview doubles as the editing canvas, so these all land *inside* the
    // stage. Each one mutates the form, which makes the manager re-stamp
    // prefills and re-derive computed fields — writes that would otherwise be
    // mirrored into the PDF as if someone had filled the form in.

    it('does not count deleting a field from the preview toolbar', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('delete-field'))

      expect(calls).toEqual({ user: 0, related: 0, foreign: 1 })
    })

    it('does not count the icon inside a toolbar button', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('delete-icon'))

      expect(calls.user).toBe(0)
      expect(calls.foreign).toBe(1)
    })

    it('does not count grabbing the drag handle', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('drag-icon'))

      expect(calls.user).toBe(0)
      expect(calls.foreign).toBe(1)
    })

    it('does not count clicking a field to select it for editing', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('field-wrap'))

      expect(calls).toEqual({ user: 0, related: 0, foreign: 1 })
    })

    it('does not count clicking a field\'s help text', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, at('field-help'))

      expect(calls.user).toBe(0)
    })

    it('does not count scrolling or tapping empty space', () => {
      // Common on mobile, and it must not arm the mirror for the next five
      // seconds. A real fill re-engages on the next control it touches.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, stage)

      expect(calls.user).toBe(0)
    })

    it('does not count working in the editor around the preview', () => {
      const { stage, sidebarInput } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, sidebarInput)

      expect(calls).toEqual({ user: 0, related: 0, foreign: 1 })
    })
  })

  describe('drops', () => {
    // The preview is a drop target twice over: respondents drop files onto
    // upload fields, and the author drags new fields in from the block palette
    // (`AddFormBlock.vue:70` and `OpenForm.vue:64` share one SortableJS group).
    // Both are native drops landing inside the stage, on the grid or on a field
    // body, so nothing else separates them.

    it('counts a file dropped on an upload field', () => {
      // No pointerdown precedes an OS drag, and FileInput cancels the drop and
      // uploads it itself, so no input follows either. This is the only signal.
      // It matters because a `url` field with `file_upload` renders a FileInput
      // and `url` values are printed.
      buildEditor()
      const { noteFileDrop, calls } = buildFillInput()

      noteFileDrop({ target: at('preview-name'), dataTransfer: { types: ['Files'] } })

      expect(calls.user).toBe(1)
    })

    it('ignores a field dragged in from the block palette', () => {
      // Carries text, never files. Counting it would arm the mirror with the
      // prefills the new field re-stamps, for an author who typed nothing.
      buildEditor()
      const { noteFileDrop, calls } = buildFillInput()

      noteFileDrop({ target: at('preview-name'), dataTransfer: { types: ['text/plain'] } })

      expect(calls.user).toBe(0)
    })

    it('ignores a reorder within the preview', () => {
      buildEditor()
      const { noteFileDrop, calls } = buildFillInput()

      noteFileDrop({ target: at('field-wrap'), dataTransfer: { types: ['text/plain', 'text/html'] } })

      expect(calls.user).toBe(0)
    })

    it('survives a drop carrying no transfer data at all', () => {
      buildEditor()
      const { noteFileDrop, calls } = buildFillInput()

      expect(() => noteFileDrop({ target: at('preview-name') })).not.toThrow()
      expect(calls.user).toBe(0)
    })
  })

  describe('the full ⌘V sequence on a field that intercepts paste', () => {
    // `MaskInput.vue:333-357` cancels the browser's paste and assigns `compVal`
    // directly, so no `input` ever fires; Quill's clipboard module does the
    // same for rich text. Both field types print, so losing this would blank a
    // pasted phone number on the PDF page — and worse, fold it into the
    // baseline so it never surfaces again.

    it('leaves the preview engaged when the model write lands', () => {
      buildEditor()
      const { classifyInteraction, noteFillInput, state } = buildPreviewSurface()
      const field = at('preview-name')

      fire(classifyInteraction, field)
      expect(state.engaged).toBe(true)

      // ⌘V is a chord, so it disengages — that is what keeps ⌘Z honest.
      press(classifyInteraction, field, { key: 'v', metaKey: true })
      expect(state.engaged).toBe(false)

      // The paste event follows, bubbles despite preventDefault(), and puts the
      // engagement back before the field writes its model.
      noteFillInput({ target: field })
      expect(state.engaged).toBe(true)
    })

    it('does the same for a cut and for a drop', () => {
      buildEditor()
      const { classifyInteraction, noteFillInput, state } = buildPreviewSurface()
      const field = at('preview-name')

      for (const key of ['x', 'v']) {
        fire(classifyInteraction, field)
        press(classifyInteraction, field, { key, metaKey: true })
        expect(state.engaged).toBe(false)
        noteFillInput({ target: field })
        expect(state.engaged).toBe(true)
      }
    })
  })

  describe('keystrokes', () => {
    // Every editor shortcut is a chord, and Nuxt UI only suppresses those while
    // a text field is focused. A date-picker trigger or a file drop zone is a
    // genuine respondent control but not a text field, so a chord landing on one
    // must not read as a fill — ⌘Z would otherwise arm the mirror with the
    // prefills its own undo re-stamps.

    it('counts typing a character', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('preview-name'), { key: 'ש' })

      expect(calls.user).toBe(1)
    })

    it('counts a shifted character', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('preview-name'), { key: 'A', shiftKey: true })

      expect(calls.user).toBe(1)
    })

    it('counts Space and Enter, which is how ARIA widgets are operated', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('scale-3'), { key: ' ' })
      press(classify, at('scale-3'), { key: 'Enter' })

      expect(calls.user).toBe(2)
    })

    it('counts arrow keys, which move between radio options', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('scale-3'), { key: 'ArrowRight' })

      expect(calls.user).toBe(1)
    })

    it('counts an Alt-composed character', () => {
      // Option on macOS and AltGr on European and Hebrew layouts produce real
      // characters, so Alt is not treated as a chord.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('preview-name'), { key: '@', altKey: true })

      expect(calls.user).toBe(1)
    })

    it('does not count undo with a non-text control focused', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('submit-form'), { key: 'z', metaKey: true })

      expect(calls.user).toBe(0)
      expect(calls.foreign).toBe(1)
    })

    it('does not count redo, save or any other editor chord', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('scale-3'), { key: 'z', metaKey: true, shiftKey: true })
      press(classify, at('scale-3'), { key: 's', metaKey: true })
      press(classify, at('scale-3'), { key: 'b', ctrlKey: true })
      press(classify, at('scale-3'), { key: 'p', metaKey: true, shiftKey: true })

      expect(calls.user).toBe(0)
    })

    it('does not count Escape or a modifier pressed on its own', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      press(classify, at('preview-name'), { key: 'Escape' })
      press(classify, at('preview-name'), { key: 'Shift' })
      press(classify, at('preview-name'), { key: 'Meta' })

      expect(calls.user).toBe(0)
    })
  })

  describe('teleported layers', () => {
    it('treats a dropdown option as belonging to whatever opened it', () => {
      // The option lives at <body> level, so it cannot be attributed by
      // position. Refreshing an engagement rather than creating one is right
      // for both a preview select and one of the editor's own.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)
      const layer = floatingLayer('<div role="option" id="opt">דיור</div>')

      fire(classify, layer.querySelector('#opt')!)

      expect(calls).toEqual({ user: 0, related: 1, foreign: 0 })
    })

    it('attributes a nested picker the same way', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)
      const layer = floatingLayer(
        '<div class="picker"><div class="month"><button id="day">14</button></div></div>',
      )

      fire(classify, layer.querySelector('#day')!)

      expect(calls.related).toBe(1)
      expect(calls.user).toBe(0)
    })
  })

  describe('value changes without a pointer or a keystroke', () => {
    // Paste, autofill, drag-and-drop and label clicks. Captured on the stage
    // wrapper rather than classified, because by the time a value has changed
    // the interaction has already been attributed.

    it('counts a paste into a preview field', () => {
      buildEditor()
      const { noteFillInput, calls } = buildFillInput()

      noteFillInput({ target: at('preview-name') })

      expect(calls.user).toBe(1)
    })

    it('counts a label click that toggles a control', () => {
      buildEditor()
      const { noteFillInput, calls } = buildFillInput()

      noteFillInput({ target: at('field-label') })

      expect(calls.user).toBe(1)
    })

    it('counts a paste the field cancels and applies itself', () => {
      // `MaskInput.vue:333-357` calls preventDefault() on paste and assigns
      // `compVal` directly, so no `input` ever fires. Quill does the same for
      // rich text. `paste` still bubbles after preventDefault(), and it arrives
      // after the ⌘V keydown — which disengages, being a chord — so this is what
      // puts the engagement back before the model write lands.
      buildEditor()
      const { noteFillInput, calls } = buildFillInput()

      noteFillInput({ target: at('preview-name') })

      expect(calls.user).toBe(1)
    })

    it('ignores a change raised inside the builder toolbar', () => {
      // Defensive: the toolbar holds no form controls today, but nothing stops
      // one being added, and it must not be able to arm the mirror.
      buildEditor()
      const { noteFillInput, calls } = buildFillInput()

      noteFillInput({ target: at('delete-field') })

      expect(calls.user).toBe(0)
    })
  })

  describe('degenerate events', () => {    it('ignores a target that has already left the document', () => {
      // Options are commonly unmounted by the time the event is handled.
      // Guessing in either direction would be wrong.
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      fire(classify, document.createElement('div'))

      expect(calls).toEqual({ user: 0, related: 0, foreign: 0 })
    })

    it('ignores everything before the preview has rendered', () => {
      const { classify, calls } = buildClassifier(null)
      document.body.innerHTML = '<div id="__nuxt"><button id="x"></button></div>'

      fire(classify, at('x'))

      expect(calls).toEqual({ user: 0, related: 0, foreign: 0 })
    })

    it('resolves a text-node target to its element', () => {
      const { stage, previewInput } = buildEditor()
      const { classify, calls } = buildClassifier(stage)
      previewInput.appendChild(document.createTextNode('שלום'))

      fire(classify, previewInput.firstChild!)

      expect(calls.user).toBe(1)
    })

    it('survives an event with no usable target', () => {
      const { stage } = buildEditor()
      const { classify, calls } = buildClassifier(stage)

      expect(() => fire(classify, window as unknown as EventTarget)).not.toThrow()
      expect(calls).toEqual({ user: 0, related: 0, foreign: 0 })
    })
  })
})
