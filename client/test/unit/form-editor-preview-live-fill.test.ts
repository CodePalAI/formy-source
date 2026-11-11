// Source invariants for the builder's live fill (אינטרנט preview → PDF preview).
//
// Two facts this feature rests on are invisible at the type level and cheap to
// undo by accident, so they are pinned here rather than left to a manual review:
// the web preview must stay mounted across mode switches, and the PDF preview
// must never let answers turn its page into a submission copy.

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = readFileSync(
  fileURLToPath(new URL(
    '../../components/open/forms/components/form-components/FormEditorPreview.vue',
    import.meta.url,
  )),
  'utf8',
)

const store = readFileSync(
  fileURLToPath(new URL('../../stores/working_form.js', import.meta.url)),
  'utf8',
)

const liveFill = readFileSync(
  fileURLToPath(new URL('../../composables/useFormPreviewLiveFill.js', import.meta.url)),
  'utf8',
)

/**
 * Lift a top-level `function name() {}` out of the SFC's <script setup> so its
 * branching can be exercised for real instead of pattern-matched. Everything it
 * closes over is injected as an argument by the caller.
 */
function extractFunction(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`)
  if (start === -1) throw new Error(`${name}() not found in FormEditorPreview.vue`)

  // Skip the parameter list first — destructured defaults like `{ withFill = true } = {}`
  // carry braces of their own that would otherwise close the body early.
  let parens = 0
  let bodyStart = -1
  for (let i = src.indexOf('(', start); i < src.length; i++) {
    if (src[i] === '(') parens++
    else if (src[i] === ')') {
      parens--
      if (parens === 0) {
        bodyStart = src.indexOf('{', i)
        break
      }
    }
  }
  if (bodyStart === -1) throw new Error(`${name}() has no body in FormEditorPreview.vue`)

  let depth = 0
  for (let i = bodyStart; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(start, i + 1)
    }
  }
  throw new Error(`${name}() is unbalanced in FormEditorPreview.vue`)
}

function compileFunction(name: string, deps: string[]) {
  const body = extractFunction(source, name)
  // eslint-disable-next-line no-new-func
  return new Function(...deps, `${body}; return ${name}`)
}

describe('FormEditorPreview live-fill invariants', () => {
  it('keeps the web preview mounted while the PDF tab is showing', () => {
    // The answers the author types live inside `open-complete-form`'s own form
    // manager. `v-if` would destroy it on every toggle, so flipping to PDF and
    // back would silently empty a half-filled form — and the PDF would have
    // nothing to draw. This must stay `v-show`.
    expect(source).toMatch(/v-show="previewMode === 'web'"/)
    expect(source).not.toMatch(/v-if="previewMode === 'web'"[\s\S]{0,400}<open-complete-form/)
  })

  it('draws the fill onto a blank form, never onto a submission copy', () => {
    // Answers otherwise imply "already submitted", which drops the required
    // asterisks, prints a "not answered" marker on every empty field and stamps
    // a submitted-at badge on a form nobody has submitted.
    expect(source).toMatch(/isSubmission:\s*false/)
  })

  it('does not send an empty answer map to the PDF', () => {
    // `{ data: {} }` would still count as a submission payload downstream; the
    // untouched PDF tab has to pass no submission at all so it renders exactly
    // the blank form it always did.
    expect(liveFill).toMatch(/hasAnswers\.value \? \{ data: answers\.value \} : null/)
  })

  it('decides where the author is working before mirroring anything', () => {
    // The manager writes into its own data for reasons that have nothing to do
    // with the person at the keyboard (a re-stamped prefill, a re-derived
    // computed field, a rebuilt structure). Diffing can't tell those from a
    // keystroke, so the mirror is gated on the author working in the preview
    // rather than in the editor around it.
    const stage = source.slice(source.indexOf('editor-preview-stage'), source.indexOf('<open-complete-form'))
    // paste/cut are not decoration: a field may cancel the browser's handling
    // and write its model itself (MaskInput, Quill), in which case no input
    // event is ever dispatched and these are the only signal.
    for (const event of ['input', 'change', 'paste', 'cut']) {
      expect(stage).toContain(`@${event}.capture="noteFillInput"`)
    }

    // Drop goes through its own guard — dragging a field in from the block
    // palette is a native drop inside the preview too.
    expect(stage).toContain('@drop.capture="noteFileDrop"')

    // The preview doubles as the editing canvas — the per-field toolbar and
    // drag handle are inside it — so "inside the stage" is not the same
    // question as "someone is filling the form in".
    expect(source).toContain("const EDITOR_AFFORDANCE = '.nffield-toolbar, .nffield-drag'")
    expect(source).toMatch(/element\.closest\(EDITOR_AFFORDANCE\)[\s\S]{0,40}element\.closest\(RESPONDENT_CONTROL\)/)

    // Pointer/key go through the document, in capture phase: select popovers
    // and date pickers teleport out of the preview subtree, so a listener on
    // the wrapper alone would never see the option being picked.
    for (const event of ['pointerdown', 'keydown']) {
      expect(source).toContain(`document.addEventListener('${event}', classifyInteraction, true)`)
      expect(source).toContain(`document.removeEventListener('${event}', classifyInteraction, true)`)
    }
    expect(liveFill).toMatch(/function changeIsUserDriven\(\)[\s\S]{0,200}engaged && lastUserInputAt !== 0 && Date\.now\(\) - lastUserInputAt <= inputGraceMs/)

    // The verdict is taken where the change is seen, not where the debounce
    // lands. Clicking the PDF tab counts as authoring, so re-asking later would
    // swallow a fill made a moment before the switch.
    expect(liveFill).toMatch(/if \(!started\) pendingUserDriven = pendingUserDriven \|\| changeIsUserDriven\(\)/)
    expect(liveFill).toMatch(/const userDriven = pendingUserDriven/)
  })

  it('counts the fill from the built page, not from the answer map', () => {
    // `web_only` fields, hidden fields and unprintable types are dropped before
    // the page is drawn, so the raw map would announce a fill over a page that
    // renders blank — and offer a blank-vs-filled choice where both are equal.
    expect(source).toMatch(/countAnsweredBlocks\(pdfDocument\.value\)/)
  })
})

describe('working_form live-fill invariants', () => {
  it('keeps the preview fill out of undo/redo', () => {
    // ⌘Z steps through the author's structural edits. Snapshotting what they
    // typed into the preview would make undo replay keystrokes instead.
    const ignoreKeys = store.slice(store.indexOf('ignoreKeys:'), store.indexOf('snapshot:'))
    expect(ignoreKeys).toContain("'previewAnswers'")
  })
})

describe('FormEditorPreview download choice', () => {
  const makeDownloadPdf = (opts: { filled: boolean, busy?: boolean, form?: unknown }) => {
    const showDownloadChoice = { value: false }
    const downloads: Array<{ withFill: boolean }> = []
    const downloadPdf = compileFunction('downloadPdf', [
      'form', 'isDownloadingPdf', 'hasPreviewAnswers', 'showDownloadChoice', 'runPdfDownload',
    ])(
      { value: 'form' in opts ? opts.form : { id: 1 } },
      { value: !!opts.busy },
      { value: opts.filled },
      showDownloadChoice,
      (args: { withFill: boolean }) => downloads.push(args),
    )
    return { downloadPdf, showDownloadChoice, downloads }
  }

  it('downloads straight away when nothing is filled in', () => {
    // An empty preview has no ambiguity to resolve — putting a dialog in front
    // of the ordinary "give me the printable form" case would be pure friction.
    const { downloadPdf, showDownloadChoice, downloads } = makeDownloadPdf({ filled: false })
    downloadPdf()

    expect(showDownloadChoice.value).toBe(false)
    expect(downloads).toEqual([{ withFill: false }])
  })

  it('asks first when the page on screen carries a sample fill', () => {
    // A blank master copy and a filled example are both reasonable things to
    // want here, and the screen doesn't say which — so ask, every time.
    const { downloadPdf, showDownloadChoice, downloads } = makeDownloadPdf({ filled: true })
    downloadPdf()

    expect(showDownloadChoice.value).toBe(true)
    expect(downloads).toEqual([])
  })

  it('does nothing while a download is already running or the form is missing', () => {
    const busy = makeDownloadPdf({ filled: true, busy: true })
    busy.downloadPdf()
    expect(busy.showDownloadChoice.value).toBe(false)
    expect(busy.downloads).toEqual([])

    const formless = makeDownloadPdf({ filled: true, form: null })
    formless.downloadPdf()
    expect(formless.showDownloadChoice.value).toBe(false)
    expect(formless.downloads).toEqual([])
  })

  it('drops the answers from the export when the author picks the blank form', () => {
    const translate = (key: string) => key
    const buildPreviewPdfOptions = compileFunction('buildPreviewPdfOptions', ['isRtlForm', 'liveFill', 't'])(
      { value: true },
      { submission: { value: { data: { abc: 'שלום' } } } },
      translate,
    )

    expect(buildPreviewPdfOptions({ withFill: false })).toEqual({
      isRtl: true,
      submission: null,
      isSubmission: false,
      // Preview, browser print and the emailed render must produce the same
      // document, so the translator travels with the options rather than being
      // picked up from whichever of them happens to have an i18n context.
      translate,
    })
    // ...and keeps them for the other choice, and for the on-screen page, which
    // calls it with no arguments at all.
    expect(buildPreviewPdfOptions({ withFill: true }).submission).toEqual({ data: { abc: 'שלום' } })
    expect(buildPreviewPdfOptions().submission).toEqual({ data: { abc: 'שלום' } })
  })
})
