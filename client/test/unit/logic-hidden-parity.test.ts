import { describe, it, expect } from 'vitest'
import parity from '../fixtures/logic-hidden-parity.json'
import {
  canBeLogicHidden,
  canBeSkipped,
  countedResponse,
  logicHiddenFieldIds,
  visibleSubmittedAnswers,
  withSelectOptionNames,
} from '../../lib/forms/logic-hidden-answers.js'
import { unreachedFieldIds } from '../../lib/forms/page-reachability.js'
import FormLogicPropertyResolver from '../../lib/forms/FormLogicPropertyResolver.js'
import { useFormStructure } from '../../lib/forms/composables/useFormStructure.js'
import { routePageIndexes } from '../../lib/forms/progress.js'
import { buildPdfBlocks, buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'

/**
 * Answers to questions the respondent's own choices hid, or that sit on a page
 * their route skipped, are neither stored, counted in a total, nor printed.
 * The browser's half of the contract in the shared fixture; the server's half,
 * and the notification email, assert the same cases in
 * api/tests/Feature/Forms/LogicHiddenAnswersTest.php and
 * api/tests/Feature/Forms/FormPageReachabilityTest.php, so the screen, the
 * stored response, the PDF and the email cannot disagree about which answers a
 * response has.
 */

const printedAnswerIds = (blocks) => blocks
  .filter((block) => block.answer !== undefined && block.answer !== null && block.answer !== '')
  .map((block) => block.id)

const condition = (fieldId, type, operator, value) => ({
  operatorIdentifier: 'and',
  children: [{ identifier: fieldId, value: { operator, property_meta: { id: fieldId, type }, value } }],
})

const mention = (fieldId, name, fallback = '') => `<span mention="true" mention-field-id="${fieldId}"`
  + ` mention-field-name="${name}" mention-fallback="${fallback}" contenteditable="false" class="mention-item">${name}</span>`

const contentOf = (blocks, id) => blocks.find((block) => block.id === id)?.content

describe('the shared email/PDF fixture', () => {
  const form = { properties: parity.properties }

  it.each(parity.cases)('$name: finds the answers its rules hid', ({ answers, hidden_by_rules: hidden }) => {
    expect([...logicHiddenFieldIds(parity.properties, answers)].sort()).toEqual([...hidden].sort())
  })

  it.each(parity.cases.filter(({ submit }) => submit))('$name: keeps what the server stores', ({ answers, stored }) => {
    expect(visibleSubmittedAnswers(form, answers)).toEqual(stored)
  })

  // Callers written before routes counted, such as the committee receipt's
  // truth test, pass the properties list itself.
  it.each(parity.cases.filter(({ submit }) => submit))('$name: keeps the same from a bare properties list', ({ answers, stored }) => {
    expect(visibleSubmittedAnswers(parity.properties, answers)).toEqual(stored)
  })

  it.each(parity.cases)('$name: prints what the email lists', ({ stored, shown, shown_with_hidden: withHidden }) => {
    expect(printedAnswerIds(buildPdfBlocks(form, { submission: stored }))).toEqual(shown)
    expect(printedAnswerIds(buildPdfBlocks(form, { submission: stored, includeHiddenFields: true })))
      .toEqual(withHidden)
  })

  it('reads a submission envelope as the stored answers', () => {
    const [stale] = parity.cases.filter(({ submit }) => !submit)
    expect(printedAnswerIds(buildPdfBlocks(form, { submission: { id: 7, data: stale.stored } })))
      .toEqual(stale.shown)
  })
})

describe('logic-hidden answers', () => {
  it('returns the answers object itself when nothing is hidden', () => {
    const answers = { car: 'כן', plate: '12-345-67' }
    expect(visibleSubmittedAnswers({ properties: parity.properties }, answers)).toBe(answers)
    expect(visibleSubmittedAnswers({ properties: [] }, answers)).toBe(answers)
  })

  it.each([
    ['a text block', { type: 'nf-text' }],
    ['a computed total', { type: 'computed' }],
    ['a PDF-only field', { pdf_display_mode: 'pdf_only' }],
    ['a rule that also sets the value', { logic: { conditions: condition('car', 'select', 'equals', 'לא'), actions: ['hide-block', 'set-value'] } }],
    ['a hidden field a rule hides again', { hidden: true }],
    ['a rule with no conditions', { logic: { conditions: {}, actions: ['hide-block'] } }],
    ['a generated reference number', { generates_auto_increment_id: true }],
    ['a generated id', { generates_uuid: true }],
  ])('never drops %s', (_label, override) => {
    const field = {
      id: 'x',
      type: 'text',
      hidden: false,
      logic: { conditions: condition('car', 'select', 'equals', 'לא'), actions: ['hide-block'] },
      ...override,
    }
    expect(canBeLogicHidden(field)).toBe(false)
  })

  it('keeps an answer whose rule cannot be read', () => {
    const properties = [
      { id: 'car', type: 'text' },
      {
        id: 'plate',
        type: 'text',
        hidden: false,
        logic: {
          conditions: { operatorIdentifier: 'xor', children: [{ identifier: 'car', value: { operator: 'equals', property_meta: { id: 'car', type: 'text' }, value: 'x' } }] },
          actions: ['hide-block'],
        },
      },
    ]
    expect(logicHiddenFieldIds(properties, { car: 'x', plate: '12-345-67' }).size).toBe(0)
  })

  it('counts a hidden answer for nothing, in the totals and in what they reveal', () => {
    const form = {
      properties: [
        { id: 'gate', type: 'text', hidden: false },
        { id: 'a', type: 'number', hidden: false },
        { id: 'b', type: 'number', hidden: false, logic: { conditions: condition('gate', 'text', 'equals', 'לא'), actions: ['hide-block'] } },
        { id: 'total', type: 'computed', formula: '{a} + {b}' },
        { id: 'reward', type: 'text', hidden: true, logic: { conditions: condition('total', 'computed', 'greater_than', 5), actions: ['show-block'] } },
      ],
    }

    // Without `b` the total has nothing to add up, so it shows nothing, and
    // the reward it had revealed is hidden again.
    const hiddenExtra = countedResponse(form, { gate: 'לא', a: 2, b: 5, reward: 'שובר' })
    expect([...hiddenExtra.excluded].sort()).toEqual(['b', 'reward'])
    expect(hiddenExtra.computed.total ?? null).toBeNull()

    const counted = countedResponse(form, { gate: 'כן', a: 4, b: 5, reward: 'שובר' })
    expect([...counted.excluded]).toEqual([])
    expect(counted.computed).toEqual({ total: 9 })
  })

  it.each([
    ['a question', { type: 'text' }, true],
    ['a question hidden in its settings', { type: 'text', hidden: true }, false],
    ['a hidden question a rule can reveal', { type: 'text', hidden: true, logic: { conditions: condition('car', 'select', 'equals', 'כן'), actions: ['show-block'] } }, true],
    ['a text block', { type: 'nf-text' }, false],
    ['a computed total', { type: 'computed' }, false],
    ['a generated id', { type: 'text', generates_uuid: true }, false],
  ])('skips the answer to %s on a page the route passes', (_label, field, expected) => {
    expect(canBeSkipped({ id: 'x', ...field })).toBe(expected)
  })
})

describe('the shared counted-response fixture', () => {
  const form = { properties: parity.counted.properties }

  it.each(parity.counted.cases)('$name', ({ answers, excluded, computed, stored }) => {
    const counted = countedResponse(form, answers)
    expect([...counted.excluded].sort()).toEqual([...excluded].sort())
    expect(counted.computed).toEqual(computed)
    expect(visibleSubmittedAnswers(form, answers)).toEqual(stored)
  })

  // A bare properties list reads as a classic form, page routes and all.
  it.each(parity.counted.cases)('$name, from a bare properties list', ({ answers, excluded, computed, stored }) => {
    const counted = countedResponse(parity.counted.properties, answers)
    expect([...counted.excluded].sort()).toEqual([...excluded].sort())
    expect(counted.computed).toEqual(computed)
    expect(visibleSubmittedAnswers(parity.counted.properties, answers)).toEqual(stored)
  })
})

describe('the shared route fixture', () => {
  const formOf = ({ properties, presentation_style, document_template }) => ({ properties, presentation_style, document_template })

  it.each(parity.routes.cases)('$name', (route) => {
    expect([...unreachedFieldIds(formOf(route), route.values)].sort()).toEqual([...route.unreached].sort())
  })

  // The browser holds a select's answer by name, and walks a classic form with
  // `useFormStructure`; the mirror has to land on the same pages.
  it.each(parity.routes.cases.filter((route) => route.presentation_style !== 'focused'))(
    '$name: walks the pages the browser walks',
    (route) => {
      const values = withSelectOptionNames(route.properties, route.values)
      const fieldState = {
        getState: (field) => {
          try {
            return { hidden: field?.pdf_display_mode === 'pdf_only' || !!new FormLogicPropertyResolver(field, values).isHidden() }
          } catch {
            return { hidden: field?.pdf_display_mode === 'pdf_only' || !!field?.hidden }
          }
        },
      }
      const structure = useFormStructure(formOf(route), { currentPage: 0 }, values, fieldState)
      const reached = routePageIndexes(structure)
      const unreached = structure.fieldGroups.value
        .flatMap((page, index) => (reached.has(index) ? [] : page.map((field) => String(field.id))))

      expect(unreached.sort()).toEqual([...route.unreached].sort())
    },
  )
})

describe('the PDF reads the respondent’s choices', () => {
  const bands = {
    properties: [
      { id: 'q1', name: 'שאלה', type: 'number', hidden: false },
      { id: 'total', name: 'ציון', type: 'computed', formula: '{q1}' },
      {
        id: 'low',
        name: 'ציון נמוך',
        type: 'nf-text',
        hidden: true,
        content: `<p>ציון נמוך: ${mention('total', 'ציון')}</p>`,
        logic: { conditions: condition('total', 'computed', 'less_than', 5), actions: ['show-block'] },
      },
      {
        id: 'high',
        name: 'ציון גבוה',
        type: 'nf-text',
        hidden: true,
        content: `<p>ציון גבוה: ${mention('total', 'ציון')}</p>`,
        logic: { conditions: condition('total', 'computed', 'greater_than_or_equal_to', 5), actions: ['show-block'] },
      },
    ],
  }

  it('prints the conclusion the score earned, with the score in it', () => {
    const blocks = buildPdfBlocks(bands, { submission: { q1: 7, total: 7 } })
    expect(blocks.map((block) => block.id)).toEqual(['q1', 'total', 'high'])
    expect(contentOf(blocks, 'high')).toContain('>7</span>')
    expect(contentOf(blocks, 'high')).not.toContain('>ציון</span>')
  })

  it('prints no conclusion on a blank form', () => {
    expect(buildPdfBlocks(bands).map((block) => block.id)).toEqual(['q1', 'total'])
  })

  const plateForm = (content) => ({
    properties: [
      ...parity.properties,
      { id: 'summary', name: 'סיכום', type: 'nf-text', hidden: false, content },
    ],
  })

  it('reads a revealed answer into a text block', () => {
    const form = plateForm(`<p>רכב: ${mention('plate', 'מספר רישוי', 'אין')}</p>`)
    const blocks = buildPdfBlocks(form, { submission: { car: 'כן', plate: '12-345-67' } })
    expect(contentOf(blocks, 'summary')).toContain('>12-345-67</span>')
  })

  it('prints the fallback for an answer the rules hid, unless hidden answers are printed', () => {
    const form = plateForm(`<p>רכב: ${mention('plate', 'מספר רישוי', 'אין')}</p>`)
    const stale = { car: 'לא', plate: '12-345-67' }
    expect(contentOf(buildPdfBlocks(form, { submission: stale }), 'summary')).toContain('>אין</span>')
    expect(contentOf(buildPdfBlocks(form, { submission: stale, includeHiddenFields: true }), 'summary'))
      .toContain('>12-345-67</span>')
  })

  it('prints the fallback, never the field name, on a blank form', () => {
    const form = plateForm(`<p>רכב: ${mention('plate', 'מספר רישוי', 'אין')}</p><p>${mention('notes', 'הערות')}</p>`)
    const content = contentOf(buildPdfBlocks(form), 'summary')
    expect(content).toContain('>אין</span>')
    expect(content).not.toContain('מספר רישוי</span>')
    expect(content).not.toContain('הערות</span>')
  })

  it('prints an answer that looks like markup as text', () => {
    const t = (key) => key
    const form = plateForm(`<p>${mention('model', 'דגם')}</p><p>${mention('notes', 'הערות')}</p>`)
    const answers = { car: 'כן', model: '<img src=http://127.0.0.1/x>', notes: '<script>alert(1)</script>' }

    const content = contentOf(buildPdfBlocks(form, { submission: answers }), 'summary')
    expect(content).toContain('&lt;img src=http://127.0.0.1/x&gt;')
    expect(content).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')

    const html = buildPdfHtml(buildPdfDocument(form, { submission: answers }), { t })
    const body = html.slice(html.indexOf('<body>'))
    // The document ends with one trusted script of its own; answers are
    // written before it.
    const rendered = body.includes('<script>') ? body.slice(0, body.indexOf('<script>')) : body
    const summary = rendered.slice(rendered.indexOf('pdf-block__static'))
    expect(rendered).not.toMatch(/<img[^>]*127\.0\.0\.1/i)
    expect(rendered).not.toMatch(/<script/i)
    expect(summary).toContain('&lt;img src=http://127.0.0.1/x&gt;')
    expect(summary).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})
