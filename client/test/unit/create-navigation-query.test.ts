import { describe, expect, it } from 'vitest'
import {
  createNavigationQuery,
  CREATE_ENTRY_STEPS,
  CREATE_START_METHODS,
  resolveCreateEntry,
  resolveCreateStartMethod,
} from '~/lib/forms/createFlow'

describe('changing a form creation starting point', () => {
  it.each([
    { import: 'tally' },
    { from: 'hero' },
    { base: 'ai', prompt: 'An earlier idea' },
  ])('clears the previous intent when returning to the chooser: %j', (intent) => {
    const query = { ...intent, campaign: 'workshop' }
    const next = createNavigationQuery(query)

    expect(next).toEqual({ campaign: 'workshop' })
    expect(query).toEqual({ ...intent, campaign: 'workshop' })
    expect(resolveCreateEntry(next, { aiAvailable: true }).step).toBe(CREATE_ENTRY_STEPS.METHOD)
    expect(resolveCreateStartMethod(next, { aiAvailable: true })).toBe(CREATE_START_METHODS.CHOOSE)
  })

  /**
   * A template is the visitor's context, not a step's leftovers.
   *
   * Every other intent describes a step that has been left behind, so moving
   * on discards it. The template describes where the visitor came from, and
   * dropping it turned "go back" into "lose the thing I clicked" — they would
   * have had to find the template again through the gallery.
   */
  it('carries an arriving template across steps', () => {
    const next = createNavigationQuery({ template: 'contact-form-template', ref: 'compare_tally' })

    expect(next).toEqual({ template: 'contact-form-template', ref: 'compare_tally' })

    const entry = resolveCreateEntry(next, { aiAvailable: true })
    expect(entry.step).toBe(CREATE_ENTRY_STEPS.METHOD)
    expect(entry.method).toBe(CREATE_START_METHODS.PREDEFINED)
    expect(entry.template).toBe('contact-form-template')
    expect(entry.templateRef).toBe('compare_tally')
  })

  it('drops the template only when asked to outright', () => {
    expect(createNavigationQuery({ template: 'contact-form-template', ref: 'compare_tally' }, CREATE_START_METHODS.CHOOSE, { dropTemplate: true }))
      .toEqual({})
  })

  it('keeps the dashboard search ref on a template suggested there', () => {
    const entry = resolveCreateEntry(
      { template: 'gym-health-declaration-form-template', ref: 'dashboard_search' },
      { aiAvailable: true },
    )

    expect(entry.method).toBe(CREATE_START_METHODS.PREDEFINED)
    expect(entry.template).toBe('gym-health-declaration-form-template')
    expect(entry.templateRef).toBe('dashboard_search')
  })

  it('does not let an import, hero, or stale prompt override a new AI choice', () => {
    const next = createNavigationQuery({
      template: 'contact-form-template',
      import: 'google_forms',
      from: 'hero',
      prompt: 'stale',
      campaign: 'workshop',
    }, CREATE_START_METHODS.AI)

    expect(next).toEqual({ base: 'ai', campaign: 'workshop', template: 'contact-form-template' })
    expect(resolveCreateEntry(next, { aiAvailable: true }).step).toBe(CREATE_ENTRY_STEPS.AI)
  })

  it('sends the blank path to the filling-experience question rather than the editor', () => {
    const next = createNavigationQuery({ campaign: 'workshop' }, CREATE_START_METHODS.BLANK)

    expect(next).toEqual({ base: 'blank', campaign: 'workshop' })
    expect(resolveCreateEntry(next, { aiAvailable: true }).step).toBe(CREATE_ENTRY_STEPS.EXPERIENCE)
  })

  it('reopens the importer on the source it was left on', () => {
    const next = createNavigationQuery({ import: 'tally' }, CREATE_START_METHODS.IMPORT)

    expect(next).toEqual({ import: 'tally' })

    const entry = resolveCreateEntry(next, { aiAvailable: true })
    expect(entry.step).toBe(CREATE_ENTRY_STEPS.IMPORT)
    expect(entry.importSource).toBe('tally')
  })
})
