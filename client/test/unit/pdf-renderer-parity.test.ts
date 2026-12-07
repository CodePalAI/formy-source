// Formy PDF feature — source-level parity guard between the two renderers.
//
// `buildPdfHtml.js` (print iframe + Browsershot) and `PdfDocumentRenderer.vue`
// (live editor preview) must draw the same document. They are separate
// engines, so a change to one silently drifting from the other is the main
// failure mode. These tests pin the seams that have drifted before:
// form branding (logo / cover) and rich-text field help.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, it, expect } from 'vitest'

const htmlBuilder = readFileSync(
  join(process.cwd(), 'lib', 'forms', 'pdf', 'buildPdfHtml.js'),
  'utf8',
)

const vueRenderer = readFileSync(
  join(
    process.cwd(),
    'components', 'open', 'forms', 'components', 'form-components',
    'PdfDocumentRenderer.vue',
  ),
  'utf8',
)

const stylesheet = readFileSync(join(process.cwd(), 'css', 'pdf.css'), 'utf8')

describe('PDF renderer parity', () => {
  it('both renderers draw repeatable groups with matching table styles', () => {
    for (const source of [htmlBuilder, vueRenderer]) {
      expect(source).toContain("block.renderType === 'repeater'")
      expect(source).toContain('PDF_REPEATER_BLANK_ROWS')
      expect(source).toContain('repeaterTotal')
    }
    for (const selector of [
      '.pdf-block__repeater',
      '.pdf-block__repeater th,.pdf-block__repeater td',
      '.pdf-block__repeater thead th',
      ".pdf-block__repeater tbody th[scope='row']",
      '.pdf-block__repeater-index',
      '.pdf-block__repeater-total',
      '.pdf-block__repeater-extra',
      '.pdf-block__repeater-empty',
    ]) {
      const rule = (source: string) => {
        const compact = source.replace(/\s+/g, '')
        const start = compact.indexOf(selector.replace(/\s+/g, '') + '{')
        expect(start, `missing ${selector}`).toBeGreaterThan(-1)
        return compact.slice(start, compact.indexOf('}', start) + 1)
      }
      expect(rule(stylesheet)).toBe(rule(htmlBuilder))
    }
  })

  it('both renderers draw the form logo and cover', () => {
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must render the branding wrapper`).toContain('pdf-page__brand')
      expect(source, `${name} must render the logo`).toContain('pdf-page__logo')
      expect(source, `${name} must render the cover`).toContain('pdf-page__cover')
    }
  })

  it('both renderers emit field help as sanitized markup, never escaped text', () => {
    expect(htmlBuilder).toMatch(/sanitizePdfDescription\(block\?\.help\)/)
    expect(vueRenderer).toMatch(/sanitizePdfDescription\(block\?\.help/)
    // A `<p>` help string cannot live inside a `<p>` wrapper.
    expect(htmlBuilder).not.toContain('<p class="pdf-block__help">${escapeHtml(block.help)}')
    expect(vueRenderer).not.toContain('class="pdf-block__help">{{ block.help }}')
  })

  it('keeps the inlined print stylesheet in sync with pdf.css for the new hooks', () => {
    for (const selector of ['.pdf-page__brand', '.pdf-page__logo', '.pdf-page__cover']) {
      expect(htmlBuilder, `PDF_PRINT_STYLES is missing ${selector}`).toContain(selector)
      expect(stylesheet, `pdf.css is missing ${selector}`).toContain(selector)
    }
  })

  // The printed accent is opt-in. Both engines must read the same resolver and
  // bind the same two custom properties, or the editor preview would promise a
  // colour the emailed PDF prints in black (or vice versa).
  it('both renderers bind the accent from the shared resolver', () => {
    expect(htmlBuilder, 'buildPdfHtml must bind the resolved accent').toContain('--pdf-accent:')
    expect(vueRenderer, 'PdfDocumentRenderer must bind the resolved accent').toContain('--pdf-accent')
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must bind the paired ink variable`).toContain('--pdf-accent-ink')
    }
    // Neither engine may re-derive the colour itself.
    expect(vueRenderer).toContain('resolvePdfAccent')
    expect(htmlBuilder + vueRenderer, 'neither engine may read form.color directly').not.toMatch(/darkenToContrast/)
  })

  it('both stylesheets define the accent fallbacks an un-opted form relies on', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} must default --pdf-accent to black`).toMatch(/--pdf-accent:\s*#111111/)
      expect(source, `${name} must default --pdf-accent-ink to white`).toMatch(/--pdf-accent-ink:\s*#ffffff/)
    }
  })

  // White text hardcoded onto an accent background is exactly what breaks when
  // the accent becomes a pale brand colour, so both engines must go through the
  // ink variable instead.
  it('neither renderer hardcodes white text on an accent background', () => {
    const ruleFor = (source, selector) => {
      const match = source.match(new RegExp(`\\.${selector}\\s*\\{([^}]*)\\}`))
      expect(match, `expected a CSS rule for .${selector}`).not.toBeNull()
      return match[1]
    }
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      for (const selector of ['pdf-page__meta-badge', 'pdf-block__scale-pill--active']) {
        const rule = ruleFor(source, selector)
        expect(rule, `${name} .${selector} must use var(--pdf-accent-ink)`).toContain('var(--pdf-accent-ink)')
        expect(rule, `${name} .${selector} must not hardcode white text`).not.toMatch(/color:\s*#fff/i)
      }
    }
  })

  // An upload is the respondent's own evidence. Both renderers must embed the
  // image itself and share one resolver, so the editor preview never promises
  // a photo the emailed PDF drops (or vice versa).
  it('both renderers embed uploaded photos through the shared resolver', () => {
    for (const [name, source] of [['buildPdfHtml.js', htmlBuilder], ['PdfDocumentRenderer.vue', vueRenderer]]) {
      expect(source, `${name} must resolve file entries from the model`).toContain('resolvePdfFileEntries')
      // Both must take the gallery shape from the model, or the preview would
      // promise a different page count than the emailed PDF.
      expect(source, `${name} must share the gallery layout`).toContain('pdfFileGalleryLayout')
      for (const hook of ['pdf-block__file-gallery', 'pdf-block__file-image']) {
        expect(source, `${name} is missing ${hook}`).toContain(hook)
      }
      // The filename chip list stays for uploads that can't be drawn.
      expect(source, `${name} must still list unprintable uploads`).toContain('pdf-block__file-label')
      // A photo carries its own label above the gallery, so neither renderer
      // captions it with the storage filename. `alt` keeps the name for a
      // photo that fails to load. (Same reasoning drives the uncaptioned
      // nf-image block; only nf-video still prints a caption.)
      expect(source, `${name} must not caption photos with their filename`).not.toContain('pdf-block__file-caption')
    }

    for (const selector of ['.pdf-block__file-gallery', '.pdf-block__file-figure', '.pdf-block__file-figure--split', '.pdf-block__file-figure--grid', '.pdf-block__file-image']) {
      expect(htmlBuilder, `PDF_PRINT_STYLES is missing ${selector}`).toContain(selector)
      expect(stylesheet, `pdf.css is missing ${selector}`).toContain(selector)
    }
  })

  // Bidirectional text: `dir="ltr"` is only correct for values that are
  // structurally Latin in every locale. Localized or user-supplied values
  // (timestamps, filenames, currency) must use `dir="auto"` in BOTH renderers,
  // otherwise the Hebrew PDF renders them scrambled.
  it('both renderers let locale/user-supplied values resolve their own direction', () => {
    for (const [name, source] of [['buildPdfHtml.js', htmlBuilder], ['PdfDocumentRenderer.vue', vueRenderer]]) {
      for (const hook of ['pdf-block__file-label', 'pdf-block__signature-file', 'pdf-page__meta-submitted']) {
        expect(source, `${name} must not force LTR on ${hook}`)
          .not.toMatch(new RegExp(`${hook}[^\n]{0,40}dir="ltr"`))
      }
      // Only the printed date skeleton stays LTR — never the localized label.
      expect(source, `${name} must not force LTR on the date label`)
        .not.toMatch(/dir="ltr"[^\n]{0,20}date_label/)
      expect(source, `${name} must isolate the date skeleton`)
        .toContain('<span dir="ltr">____ / ____ / ________</span>')
    }
  })

  it('keeps the RTL typography overrides in sync between both stylesheets', () => {
    const overrides = [
      ".pdf-document[dir='rtl'] .pdf-certificate__label",
      ".pdf-document[dir='rtl'] .pdf-page__meta-submitted",
      ".pdf-document[dir='rtl'] .pdf-page__footer-title",
    ]
    for (const selector of overrides) {
      expect(htmlBuilder, `PDF_PRINT_STYLES is missing ${selector}`).toContain(selector)
      expect(stylesheet, `pdf.css is missing ${selector}`).toContain(selector)
    }
  })

  // User content (labels, answers, options, matrix headers, titles) must be
  // wrapped in an isolating span in BOTH renderers, so an English answer in a
  // Hebrew form keeps its trailing punctuation.
  it('both renderers isolate author/respondent supplied text', () => {
    // The HTML builder routes everything through the shared helpers.
    expect(htmlBuilder).toMatch(/const autoText = \(value\) =>/)
    for (const call of ['autoText(block.name)', 'autoLines(formatAnswer(block))', 'autoText(String(c))', 'autoText(String(r))', 'autoText(statusLabel)']) {
      expect(htmlBuilder, `buildPdfHtml.js must use ${call}`).toContain(call)
    }
    // The Vue renderer uses inline spans; assert the same seams are covered.
    for (const seam of [
      '<span dir="auto">{{ block.name }}</span>',
      '<span dir="auto">{{ option.name || option.value || option }}</span>',
      '<span v-else dir="auto">{{ formatAnswer(block) }}</span>',
      '<th scope="row"><span dir="auto">{{ row }}</span></th>',
      '<span dir="auto">{{ paymentStatusLabel(block) }}</span>',
    ]) {
      expect(vueRenderer, `PdfDocumentRenderer.vue must isolate ${seam}`).toContain(seam)
    }
  })

  // A multi-line answer is several paragraphs. `dir="auto"` resolves direction
  // once per element, so one wrapper around the whole value lets an English
  // first line impose LTR on every Hebrew line below it. Both renderers must
  // give each physical line its own auto-direction element.
  it('both renderers resolve direction per line of a multi-line answer', () => {
    expect(htmlBuilder, 'buildPdfHtml.js must split multi-line answers')
      .toMatch(/const autoLines = \(value\) => \{/)
    expect(htmlBuilder, 'buildPdfHtml.js must emit a per-line element')
      .toContain('<span class="pdf-block__answer-line" dir="auto">')
    expect(vueRenderer, 'PdfDocumentRenderer.vue must split multi-line answers')
      .toMatch(/function answerLines\(value\) \{/)
    expect(vueRenderer, 'PdfDocumentRenderer.vue must emit a per-line element')
      .toContain('class="pdf-block__answer-line" dir="auto"')

    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} is missing .pdf-block__answer-line`).toContain('.pdf-block__answer-line')
    }
  })

  // The preview and the export must measure Hebrew with the same face: a
  // different first font means different advance widths, which means different
  // line wrapping AND different pagination between what the author sees and
  // what the respondent receives.
  it('both stylesheets declare the same document font stack', () => {
    // One is minified, the other is not — compare the declared faces, not the
    // whitespace between them.
    const fontStack = (source: string) => source
      .match(/\.pdf-document\s*\{[^}]*?font-family:\s*([^;]+);/)?.[1]
      .split(',')
      .map((face) => face.trim())
      .join(',')

    const inlined = fontStack(htmlBuilder)
    const external = fontStack(stylesheet)
    expect(inlined, 'PDF_PRINT_STYLES has no .pdf-document font-family').toBeTruthy()
    expect(external, 'pdf.css has no .pdf-document font-family').toBeTruthy()
    expect(inlined).toBe(external)
  })

  // The body is a deterministic 12-column grid: which fields pair up is
  // authored, not emergent from intrinsic content width. If one stylesheet
  // still lays it out with flex-wrap the two engines paginate differently.
  it('both stylesheets lay the page body out as a 12-column grid', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-page__body\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-page__body rule`).toBeTruthy()
      expect(rule[0], `${name} must lay the body out as a grid`).toMatch(/display:\s*grid/)
      expect(rule[0], `${name} must declare 12 columns`).toMatch(/grid-template-columns:\s*repeat\(12,\s*1fr\)/)
      for (const span of [3, 4, 6, 8, 9, 12]) {
        expect(source, `${name} is missing .pdf-block--span-${span}`).toContain(`.pdf-block--span-${span}`)
      }
    }
  })

  // `word-break: break-word` is non-standard and breaks Hebrew words mid-word.
  it('never breaks answer text mid-word', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__line--filled\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__line--filled rule`).toBeTruthy()
      const declarations = rule[0].replace(/\/\*[\s\S]*?\*\//g, '')
      expect(declarations, `${name} must not break Hebrew words`).not.toMatch(/word-break/)
      expect(declarations, `${name} must wrap with overflow-wrap`).toMatch(/overflow-wrap:\s*anywhere/)
    }
  })

  // A multi-line answer renders as a `<p class="pdf-block__line">`, so the UA's
  // `margin: 1em 0` would inject ~12px of dead space above the first answer line
  // and make the filled block taller than the blank one it paginates against.
  it('zeroes the block margin on the writing rule in both stylesheets', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__line\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__line rule`).toBeTruthy()
      const declarations = rule[0].replace(/\/\*[\s\S]*?\*\//g, '')
      expect(declarations, `${name} must reset the UA <p> margin`).toMatch(/margin-block:\s*0/)
    }
  })

  // `labelLayout` is resolved once in the model so the two engines cannot
  // disagree about which labels get their own line above the writing rule.
  it('both renderers take the stacked-label decision from the model', () => {
    expect(htmlBuilder, 'buildPdfHtml.js must read block.labelLayout')
      .toContain("block.labelLayout === 'stacked'")
    expect(vueRenderer, 'PdfDocumentRenderer.vue must read block.labelLayout')
      .toContain("block?.labelLayout === 'stacked'")
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} is missing .pdf-block__label--wrap`).toContain('.pdf-block__label--wrap')
    }
  })

  // An answer taller than a sheet is split across pages by the model. Without a
  // marker on the tail chunks a reader cannot tell a continuation apart from the
  // same question having been answered twice.
  it('both renderers mark a continued answer, and both stylesheets style it', () => {
    for (const [name, source] of [['buildPdfHtml.js', htmlBuilder], ['PdfDocumentRenderer.vue', vueRenderer]]) {
      expect(source, `${name} must render the continuation marker`)
        .toContain('pdf-block__label-continued')
      expect(source, `${name} must localize the continuation marker`)
        .toContain('editor.preview.pdf.continued')
      expect(source, `${name} must read block.isContinuation`).toContain('isContinuation')
    }
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} is missing .pdf-block__label-continued`)
        .toMatch(/\.pdf-block__label-continued\s*\{/)
    }
  })

  // A PDF shows a rating only in stars, with no number beside them, so a star
  // not chosen is information and needs 3:1 on the paper. --pdf-rule-soft,
  // #d1d5db, was 1.47:1; --pdf-muted, #6b7280, is 4.83:1.
  it('draws a star not chosen in the muted ink in both stylesheets', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__rating-star\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__rating-star rule`).toBeTruthy()
      expect(rule[0], `${name} must draw unchosen stars in --pdf-muted`).toMatch(/color:\s*var\(--pdf-muted\)/)
    }
  })

  it('never puts the isolation dir on a table header, which would flip its alignment', () => {
    for (const [name, source] of [['buildPdfHtml.js', htmlBuilder], ['PdfDocumentRenderer.vue', vueRenderer]]) {
      expect(source, `${name} must keep dir off <th>`).not.toMatch(/<th[^>]*\sdir=/)
    }
  })

  // `width`/`height` are inert on a non-replaced inline element. The choice and
  // boolean rows are inline-flex so their children get blockified, but a matrix
  // <td> is not — the mark collapsed to a 2px sliver until the base rule
  // declared a display of its own.
  it('gives the choice mark an explicit display so its box applies outside flex rows', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__choice-mark\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__choice-mark rule`).toBeTruthy()
      expect(rule[0], `${name} must declare a display on .pdf-block__choice-mark`).toMatch(/display:\s*inline-block/)
    }
  })

  // A single-choice list stacks one option per line; a multi-select wraps. The
  // HTML builder used to emit neither modifier, so every radio list printed
  // *wrapped* while the preview stacked it — a different height, and therefore
  // a different page count, from the document the author approved. That is the
  // exact class of drift these tests exist to catch, and 18 assertions missed
  // it because they all checked marks and never checked layout.
  it('both renderers stack a single-choice list and wrap a multi-choice one', () => {
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must distinguish a single-choice list's layout`)
        .toContain('pdf-block__choices--single')
    }
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__choices--single\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__choices--single rule`).toBeTruthy()
      expect(rule[0], `${name} must stack single-choice options`).toMatch(/flex-direction:\s*column/)
      expect(rule[0], `${name} must stop single-choice options wrapping`).toMatch(/flex-wrap:\s*nowrap/)
    }
  })

  // `radio` and `select` are the same thing on paper: pick one. Treating only
  // `select` as single-choice printed a radio field with square checkboxes and
  // a wrapped list, inviting the reader to tick more than one answer.
  it('all three surfaces agree on what counts as a single-choice field', () => {
    const sources: [string, string][] = [
      ['buildPdfHtml', htmlBuilder],
      ['PdfDocumentRenderer', vueRenderer],
      ['PdfDocumentModel', readFileSync(
        join(process.cwd(), 'lib', 'forms', 'pdf', 'PdfDocumentModel.js'),
        'utf8',
      )],
    ]
    for (const [name, source] of sources) {
      expect(source, `${name} must treat both select and radio as single-choice`)
        .toMatch(/rawType === 'select' \|\| block\??\.?rawType === 'radio'/)
    }
  })

  // The alignment control in BlockOptions wrote `align`, the web renderer
  // honoured it, and the entire PDF side ignored it — so an author who centred
  // a paragraph saw it move in the web preview and stay put in the PDF preview,
  // the PDF download and every emailed copy. Both renderers must emit the class
  // from the one shared helper, and both stylesheets must carry the rules.
  it('both renderers emit the author\'s block alignment from the shared helper', () => {
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must resolve alignment through pdfBlockAlignClass`)
        .toContain('pdfBlockAlignClass')
    }
    // In the editor preview `blockWidthClasses()` returns nothing, because the
    // grid span has to live on the track instead. Alignment must NOT ride along
    // on it, or the control would be dead in the one preview authors click it in.
    expect(vueRenderer, 'PdfDocumentRenderer must bind alignment separately from the width classes')
      .toContain('[blockWidthClasses(block), blockAlignClass(block)]')
  })

  it('keeps the alignment rules in both stylesheets', () => {
    for (const align of ['left', 'center', 'right', 'justify']) {
      for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
        const rule = source.match(new RegExp(`\\.pdf-block--align-${align}\\s*\\{[^}]*\\}`))
        expect(rule, `${name} is missing the .pdf-block--align-${align} rule`).toBeTruthy()
        expect(rule[0], `${name} must set text-align for ${align}`)
          .toMatch(new RegExp(`text-align:\\s*${align}`))
      }
    }
    // A media figure is a flex column pinned to `align-items: center`, which
    // `text-align` cannot move, so it needs its own mapping on both surfaces.
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} must align a left-aligned media figure`)
        .toMatch(/\.pdf-block--align-left[\s\S]{0,80}\.pdf-block__media[\s\S]{0,60}flex-start/)
      expect(source, `${name} must align a right-aligned media figure`)
        .toMatch(/\.pdf-block--align-right[\s\S]{0,80}\.pdf-block__media[\s\S]{0,60}flex-end/)
    }
  })

  // Three more settings that were authored, validated and stored, honoured by
  // the web form, and dropped on the floor by both PDF engines — the same
  // failure as `align`. Pinned here so neither engine can quietly lose them.
  it('both renderers refuse to print a label the author hid', () => {
    expect(htmlBuilder, 'buildPdfHtml must gate its labels on the hidden-name flag')
      .toMatch(/showsLabel\s*=\s*\(block\)\s*=>\s*!block\?\.hideName/)
    expect(htmlBuilder, 'buildPdfHtml stacked labels must respect it')
      .toMatch(/stackedLabelHtml\s*=\s*\(block,\s*t\)\s*=>\s*showsLabel\(block\)/)
    expect(htmlBuilder, 'buildPdfHtml inline labels must respect it')
      .toMatch(/inlineLabelHtml\s*=\s*\(block\)\s*=>\s*block\.name\s*&&\s*showsLabel\(block\)/)

    expect(vueRenderer, 'PdfDocumentRenderer must define the same gate')
      .toMatch(/function showsLabel\(block\)\s*\{\s*return !block\?\.hideName/)
    // Every printed label in the preview goes through the gate.
    const stacked = vueRenderer.match(/<p[^>]*class="pdf-block__label pdf-block__label--stacked"/g) || []
    expect(stacked.length, 'expected the stacked label variants to still exist').toBeGreaterThan(0)
    for (const tag of stacked) {
      expect(tag, 'a stacked label is not gated on showsLabel').toContain('v-if="showsLabel(block)"')
    }
    const inline = vueRenderer.match(/<p v-if="[^"]*" :class="inlineLabelClass\(block\)"/g) || []
    expect(inline.length, 'expected the inline label variants to still exist').toBeGreaterThan(0)
    for (const tag of inline) {
      expect(tag, 'an inline label is not gated on showsLabel').toContain('showsLabel(block)')
    }
  })

  it('both renderers offer help above and below the input', () => {
    expect(htmlBuilder, 'buildPdfHtml must read the authored help position')
      .toMatch(/isHelpAbove\s*=\s*\(block\)\s*=>\s*block\?\.helpPosition === 'above_input'/)
    expect(vueRenderer, 'PdfDocumentRenderer must read the authored help position')
      .toMatch(/function isHelpAbove\(block\)\s*\{\s*return block\?\.helpPosition === 'above_input'/)

    // Both slots must be wired the same number of times, or one placement is
    // reachable in one engine and not the other.
    const htmlAbove = (htmlBuilder.match(/helpAboveHtml\(block\)/g) || []).length
    const htmlBelow = (htmlBuilder.match(/helpBelowHtml\(block\)/g) || []).length
    expect(htmlAbove, 'buildPdfHtml must render an above-slot per block').toBeGreaterThan(0)
    expect(htmlBelow, 'buildPdfHtml above/below slots must pair up').toBe(htmlAbove)

    const vueAbove = (vueRenderer.match(/helpHtmlFor\(block\) && isHelpAbove\(block\)/g) || []).length
    const vueBelow = (vueRenderer.match(/helpHtmlFor\(block\) && !isHelpAbove\(block\)/g) || []).length
    expect(vueAbove, 'PdfDocumentRenderer must render an above-slot per block').toBeGreaterThan(0)
    expect(vueBelow, 'PdfDocumentRenderer above/below slots must pair up').toBe(vueAbove)
    // Not an equality check across engines: `buildPdfHtml` returns early for a
    // blank submission answer and so splits the default field into two
    // branches, where the Vue template folds both into one `v-if`. What has to
    // hold is that every block type is covered on both sides.
    expect(vueAbove, 'PdfDocumentRenderer is missing help slots on some branches').toBeGreaterThanOrEqual(12)
    expect(htmlAbove, 'buildPdfHtml is missing help slots on some branches').toBeGreaterThanOrEqual(12)
  })

  it('both renderers name the ends of a scale', () => {
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must render the endpoint row`).toContain('pdf-block__scale-endpoints')
      expect(source, `${name} must read the minimum caption`).toContain('minLabel')
      expect(source, `${name} must read the maximum caption`).toContain('maxLabel')
      // The pills are forced LTR so they read low-to-high; the captions have to
      // share that track or they swap ends in a Hebrew document.
      expect(source, `${name} must keep the captions in the pills' LTR track`)
        .toMatch(/pdf-block__scale-endpoints"[^>]*dir="ltr"|pdf-block__scale-endpoints" dir="ltr"/)
    }
  })

  // The letterhead is the organisation's paper. The editor preview promises
  // what the emailed PDF prints, so both engines take the page's margins and
  // artwork from one helper and draw the same header and footer markup.
  it('both renderers draw the letterhead from the shared page-surface helper', () => {
    for (const [name, source] of [['buildPdfHtml', htmlBuilder], ['PdfDocumentRenderer', vueRenderer]]) {
      expect(source, `${name} must style the page from pdfPageSurfaceStyle`).toContain('pdfPageSurfaceStyle(')
      expect(source, `${name} must mark a letterhead page`).toContain('pdf-page--letterhead')
      expect(source, `${name} must mark a paper page`).toContain('pdf-page--paper')
      for (const hook of ['pdf-letterhead--head', 'pdf-letterhead--foot', 'pdf-letterhead__logo', 'pdf-letterhead__name', 'pdf-letterhead__contact', 'pdf-letterhead--rule', '--pdf-letterhead-rule']) {
        expect(source, `${name} is missing ${hook}`).toContain(hook)
      }
      // Measured pagination copies the chrome onto the pages it adds by
      // looking for these markers.
      expect(source, `${name} must mark the letterhead header`).toContain('data-pdf-page-chrome="head"')
      expect(source, `${name} must mark the letterhead footer`).toContain('data-pdf-page-chrome="foot"')
    }
  })

  it('keeps the letterhead rules in both stylesheets', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      expect(source, `${name} must take the page's top margin from the letterhead`)
        .toMatch(/padding-block-start:\s*var\(--pdf-page-padding-top,\s*var\(--pdf-page-padding-block\)\)/)
      expect(source, `${name} must take the page's bottom margin from the letterhead`)
        .toMatch(/padding-block-end:\s*var\(--pdf-page-padding-bottom,\s*var\(--pdf-page-padding-block\)\)/)
      expect(source, `${name} must drop the accent bar under a letterhead`)
        .toMatch(/\.pdf-page--letterhead::before\s*\{\s*content:\s*none;?\s*\}/)
      for (const selector of ['.pdf-letterhead', '.pdf-letterhead--head', '.pdf-letterhead--foot', '.pdf-letterhead--center', '.pdf-letterhead--end', '.pdf-letterhead__logo', '.pdf-letterhead__name', '.pdf-letterhead__contact']) {
        expect(source, `${name} is missing ${selector}`).toMatch(new RegExp(`${selector.replace(/[.-]/g, '\\$&')}\\s*\\{`))
      }
    }
  })

  it('keeps the scale endpoint rules in both stylesheets', () => {
    for (const [name, source] of [['PDF_PRINT_STYLES', htmlBuilder], ['pdf.css', stylesheet]]) {
      const rule = source.match(/\.pdf-block__scale-endpoints\s*\{[^}]*\}/)
      expect(rule, `${name} is missing the .pdf-block__scale-endpoints rule`).toBeTruthy()
      expect(rule[0], `${name} must push the captions to opposite ends`)
        .toMatch(/justify-content:\s*space-between/)
      expect(source, `${name} is missing the maximum-caption rule`)
        .toMatch(/\.pdf-block__scale-endpoint--max\s*\{[^}]*text-align:\s*right/)
    }
  })
})
