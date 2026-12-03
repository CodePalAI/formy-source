import { describe, expect, it } from 'vitest'
import { computed, reactive } from 'vue'
import { useFormStructure } from '../../lib/forms/composables/useFormStructure.js'
import { countableRequiredFields, routePageIndexes } from '../../lib/forms/progress.js'

/**
 * The bar used to count the `required` flag the author typed, which is not the
 * same thing as the questions in front of the respondent.
 *
 * A form that hid one required question behind a rule could therefore never
 * reach 100%. The respondent answered everything they could see, the bar said
 * four of five, and the missing fifth was on no screen they could reach. The
 * mirror case was just as bad: a rule that made a field required added nothing
 * to the denominator, so the bar hit 100% and the submission was then rejected
 * for a field the bar had just declared finished.
 */

const states = (entries: Record<string, { required?: boolean, hidden?: boolean }>) =>
  new Map(Object.entries(entries).map(([id, state]) => [id, { required: false, hidden: false, ...state }]))

const ids = (fields: Array<{ id: string }>) => fields.map(field => field.id)

describe('how far along the form says you are', () => {
  it('stops counting a required question a rule has hidden', () => {
    const properties = [
      { id: 'name', required: true },
      { id: 'vat-number', required: true },
    ]

    expect(ids(countableRequiredFields(properties, states({
      'name': { required: true },
      'vat-number': { required: true, hidden: true },
    })))).toEqual(['name'])
  })

  it('starts counting a question a rule has made required', () => {
    const properties = [
      { id: 'name', required: true },
      { id: 'reason', required: false },
    ]

    expect(ids(countableRequiredFields(properties, states({
      'name': { required: true },
      'reason': { required: true },
    })))).toEqual(['name', 'reason'])
  })

  it('stops counting a question a rule has made optional', () => {
    const properties = [
      { id: 'name', required: true },
      { id: 'phone', required: true },
    ]

    expect(ids(countableRequiredFields(properties, states({
      'name': { required: true },
      'phone': { required: false },
    })))).toEqual(['name'])
  })

  it('leaves a hidden question out even when the rule also required it', () => {
    const properties = [{ id: 'vat-number', required: false }]

    expect(countableRequiredFields(properties, states({
      'vat-number': { required: true, hidden: true },
    }))).toEqual([])
  })

  it('falls back to the authored flag before logic has resolved anything', () => {
    const properties = [
      { id: 'name', required: true },
      { id: 'notes', required: false },
    ]

    expect(ids(countableRequiredFields(properties, null))).toEqual(['name'])
    expect(ids(countableRequiredFields(properties, new Map()))).toEqual(['name'])
  })

  it('ignores layout blocks and anything without an id', () => {
    const properties = [
      { id: 'name', required: true },
      { type: 'nf-text', required: true },
      null,
    ]

    expect(ids(countableRequiredFields(properties, null))).toEqual(['name'])
  })

  it('survives a form with no fields at all', () => {
    expect(countableRequiredFields(undefined, null)).toEqual([])
    expect(countableRequiredFields([], states({}))).toEqual([])
  })
})

describe('whether the bar should appear at all', () => {
  // The bar hides itself on a form with nothing required, because a bar
  // permanently at 100% reads as broken. That guard and the fraction have to
  // ask the same question: counting the authored flag in one and the resolved
  // set in the other brings the degenerate case back the moment a rule hides
  // the only required field — full bar, "0 of 0", nothing typed yet.
  const countsAsShowable = (properties, statesById) =>
    countableRequiredFields(properties, statesById).length > 0

  it('hides when logic has left nothing required', () => {
    const properties = [
      { id: 'company_number', required: true },
      { id: 'notes' },
    ]

    expect(countsAsShowable(properties, states({ company_number: { hidden: true } }))).toBe(false)
  })

  it('appears once logic makes something required', () => {
    const properties = [{ id: 'notes' }]

    expect(countsAsShowable(properties, states({ notes: { required: true } }))).toBe(true)
  })

  it('still hides a form that never required anything', () => {
    expect(countsAsShowable([{ id: 'notes' }], states({}))).toBe(false)
  })
})

/**
 * A page break can send a respondent past a page with `skip-to-page`. The
 * questions on that page are never put, and the server does not enforce them
 * (`FormPageReachability`), so the bar has to stop counting them too: counted,
 * a company that skipped the private-person page finished every question it was
 * shown and was told it had answered two of three.
 */
describe('a required question on a page the route jumps over', () => {
  const field = (id: string, extra = {}) => ({ id, name: id, type: 'text', required: true, ...extra })
  const pageBreak = (id: string, extra = {}) => ({ id, name: id, type: 'nf-page-break', ...extra })
  const properties = [
    field('kind'),
    pageBreak('b1', {
      logic: {
        actions: ['skip-to-page'],
        skipTo: 'b2',
        conditions: {
          operatorIdentifier: 'and',
          children: [{
            identifier: 'kind',
            value: { property_meta: { id: 'kind', type: 'text' }, operator: 'equals', value: 'company' },
          }],
        },
      },
    }),
    field('id-number'),
    pageBreak('b2'),
    field('company-number'),
  ]

  const structureFor = (data: Record<string, unknown>) => useFormStructure(
    computed(() => ({ properties })),
    reactive({ currentPage: 0 }),
    computed(() => data),
    { getState: (f: { hidden?: boolean }) => ({ hidden: !!f.hidden, hiddenIndicator: false }) },
  )

  const counted = (data: Record<string, unknown>) => {
    const structure = structureFor(data)
    const route = routePageIndexes(structure)
    return ids(countableRequiredFields(
      properties,
      null,
      route ? (_field: unknown, index: number) => route.has(structure.getPageForField(index)) : null,
    ))
  }

  it('leaves out the page a branch skips', () => {
    expect(counted({ kind: 'company' })).toEqual(['kind', 'company-number'])
  })

  it('counts every page while the branch does not apply', () => {
    expect(counted({ kind: 'private' })).toEqual(['kind', 'id-number', 'company-number'])
  })

  it('counts every page when the structure cannot walk the route', () => {
    expect(routePageIndexes(null)).toBeNull()
    expect(routePageIndexes({ pageCount: { value: 3 } })).toBeNull()
  })
})
