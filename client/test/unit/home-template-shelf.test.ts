import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HOME_TEMPLATE_REF_MAX_LENGTH, HOME_TEMPLATE_REF_PATTERN, homeTemplateRef } from '../../lib/auth/template-intent.js'
import { localCatalogRecords, localizeTemplateCatalog } from '../support/template-content.js'
import { prepareTemplateCatalog } from '../../composables/query/useTemplates.js'
import { HOME_FORM_STARTERS, HOME_STARTER_SLUGS } from '../../lib/landing/home-starters.js'
import { templateStartTarget } from '../../lib/landing/template-start.js'
import {
  HOME_SHELF_CARD_LIMIT,
  HOME_TEMPLATE_SHELVES,
  buildHomeTemplateShelf,
  homeTemplateCardName,
} from '../../lib/templates/home-template-shelf.js'

type CatalogTemplate = {
  slug: string
  name: string
  types?: string[]
  short_description?: string
  structure?: { properties?: Array<{ type?: string }> }
}

const apiCatalog: CatalogTemplate[] = localCatalogRecords()
const apiBySlug = new Map(apiCatalog.map(template => [template.slug, template]))
const HEBREW = /[\u0590-\u05FF]/

function template(slug: string, types: string[] = [], extra: Partial<CatalogTemplate> = {}): CatalogTemplate {
  return { slug, name: `שם ${slug}`, types, short_description: 'תיאור', ...extra }
}

describe('homepage template shelf', () => {
  it('returns null for anything that is not a usable catalog', () => {
    expect(buildHomeTemplateShelf(null)).toBeNull()
    expect(buildHomeTemplateShelf({} as never)).toBeNull()
    expect(buildHomeTemplateShelf([])).toBeNull()
    expect(buildHomeTemplateShelf([{ slug: '', name: 'x' }, { slug: 'a' }] as never)).toBeNull()
  })

  it('counts the whole catalog per chip but keeps excluded and government forms off the cards', () => {
    const catalog = [
      template('form-101', ['employment_forms']),
      template('job-application-form-template', ['application_forms', 'employment_forms']),
      template('employment-agreement-form-template', ['employment_forms']),
      template('client-feedback-form-template', ['feedback_forms']),
    ]
    const shelf = buildHomeTemplateShelf(catalog, { exclude: ['employment-agreement-form-template'] })!

    expect(shelf.total).toBe(4)
    const staff = shelf.shelves.find(s => s.key === 'staff')!
    expect(staff.count).toBe(3)
    expect(staff.slugs).toEqual(['job-application-form-template'])
    expect(shelf.shelves[0]).toMatchObject({ key: 'all', count: 4 })
    expect(shelf.shelves[0].slugs).not.toContain('form-101')
    expect(shelf.shelves[0].slugs).not.toContain('employment-agreement-form-template')
    expect(Object.keys(shelf.items).sort()).toEqual(['client-feedback-form-template', 'job-application-form-template'])
  })

  it('drops chips with no cards but always keeps "all" first', () => {
    const shelf = buildHomeTemplateShelf([template('client-feedback-form-template', ['feedback_forms'])])!
    expect(shelf.shelves.map(s => s.key)).toEqual(['all', 'feedback'])
  })

  it('opens each chip on its lead cards, only where the catalog files them under that chip', () => {
    const contracts = HOME_TEMPLATE_SHELVES.find(s => s.key === 'contracts')!
    const catalog = [
      template('zz-filler-contract', ['legal_forms']),
      template(contracts.lead[1], ['legal_forms']),
      template(contracts.lead[0], ['legal_forms']),
      // A lead slug the catalog files elsewhere stays out of this chip.
      template(contracts.lead[2], ['feedback_forms']),
    ]
    const shelf = buildHomeTemplateShelf(catalog)!
    const chip = shelf.shelves.find(s => s.key === 'contracts')!
    expect(chip.slugs).toEqual([contracts.lead[0], contracts.lead[1], 'zz-filler-contract'])
    expect(chip.count).toBe(3)
  })

  it('caps every chip at the card limit', () => {
    const catalog = Array.from({ length: 20 }, (_, i) => template(`survey-${i}-form-template`, ['survey_templates']))
    const shelf = buildHomeTemplateShelf(catalog)!
    for (const chip of shelf.shelves) expect(chip.slugs.length).toBeLessThanOrEqual(HOME_SHELF_CARD_LIMIT)
    expect(buildHomeTemplateShelf(catalog, { limit: 2 })!.shelves[0].slugs).toHaveLength(2)
  })

  it('names the form rather than the template and trims long descriptions', () => {
    expect(homeTemplateCardName('תבנית לטופס בקשת תור')).toBe('טופס בקשת תור')
    expect(homeTemplateCardName('תבנית להסכם אימון אישי')).toBe('הסכם אימון אישי')
    expect(homeTemplateCardName('תבנית חוזה שכירות')).toBe('חוזה שכירות')
    expect(homeTemplateCardName('הצהרת בריאות')).toBe('הצהרת בריאות')
    expect(homeTemplateCardName('תבנית')).toBe('תבנית')

    const long = 'מילה '.repeat(80)
    const shelf = buildHomeTemplateShelf([template('a-form-template', [], { short_description: long })])!
    expect(shelf.items['a-form-template'].short_description.length).toBeLessThanOrEqual(200)
  })

  it('only leads with slugs that are distinct and make valid per-template refs', () => {
    for (const chip of HOME_TEMPLATE_SHELVES) {
      expect(new Set(chip.lead).size).toBe(chip.lead.length)
      for (const slug of chip.lead) {
        expect(homeTemplateRef('templates', slug)).toMatch(HOME_TEMPLATE_REF_PATTERN)
        expect(homeTemplateRef('templates', slug)!.length).toBeLessThanOrEqual(HOME_TEMPLATE_REF_MAX_LENGTH)
      }
    }
  })

  it('builds Hebrew cards from the real catalog', () => {
    const localized = localizeTemplateCatalog(prepareTemplateCatalog(apiCatalog, { summary: true, public_only: true }))
    const shelf = buildHomeTemplateShelf(localized, { exclude: HOME_STARTER_SLUGS })!

    expect(shelf.total).toBe(localized.length)
    expect(shelf.shelves[0].slugs).toHaveLength(HOME_SHELF_CARD_LIMIT)
    for (const item of Object.values(shelf.items)) expect(item.name).toMatch(HEBREW)
    for (const slug of HOME_STARTER_SLUGS) expect(shelf.items[slug]).toBeUndefined()
  })
})

describe('homepage form starters', () => {
  const forms = HOME_FORM_STARTERS.flatMap(cluster => cluster.forms)

  it('has three clusters of four distinct forms', () => {
    expect(HOME_FORM_STARTERS).toHaveLength(3)
    for (const cluster of HOME_FORM_STARTERS) expect(cluster.forms).toHaveLength(4)
    expect(new Set(HOME_STARTER_SLUGS).size).toBe(forms.length)
    expect(new Set(forms.map(form => form.label)).size).toBe(forms.length)
    expect(new Set(HOME_FORM_STARTERS.map(cluster => cluster.anchor)).size).toBe(3)
  })

  it.each(forms.map(form => [form.slug, form]))('%s is a real public template with Hebrew content', (slug, form) => {
    const apiTemplate = apiBySlug.get(slug)
    expect(apiTemplate, `${slug} is missing from the API catalog`).toBeDefined()

    const [localized] = localizeTemplateCatalog(prepareTemplateCatalog([apiTemplate], { summary: true, public_only: true }))
    expect(localized.name).toMatch(HEBREW)
    expect(homeTemplateRef('start', slug)).toMatch(HOME_TEMPLATE_REF_PATTERN)

    if (form.signature) {
      const fieldTypes = (apiTemplate!.structure?.properties || []).map(field => field.type)
      expect(fieldTypes, `${slug} promises a signature it does not have`).toContain('signature')
    }
  })
})

describe('homepage template start target', () => {
  it('opens the template in the guest editor, with the per-template ref, to sign up at publish', () => {
    expect(templateStartTarget('work-log-form-template', { surface: 'start' })).toEqual({
      name: 'forms-create-guest',
      query: { template: 'work-log-form-template', ref: 'home_start_work_log_form_template' },
    })
  })

  it('sends a guest on a closed self-hosted instance to login instead', () => {
    expect(templateStartTarget('work-log-form-template', { surface: 'templates', selfHosted: true })).toEqual({
      name: 'login',
      query: { ref: 'home_templates_work_log_form_template', template: 'work-log-form-template' },
    })
  })

  it('sends a signed-in visitor straight to the editor', () => {
    expect(templateStartTarget('work-log-form-template', { surface: 'start', signedIn: true })).toEqual({
      name: 'forms-create',
      query: { template: 'work-log-form-template', ref: 'home_start_work_log_form_template' },
    })
  })

  it('falls back to the surface ref when a slug is too long for a stored ref', () => {
    const slug = `${'a'.repeat(70)}-form-template`
    expect(templateStartTarget(slug, { surface: 'templates' })).toEqual({
      name: 'forms-create-guest',
      query: { template: slug, ref: 'home_templates_other' },
    })
  })

  it('refuses bad slugs and unknown surfaces', () => {
    expect(templateStartTarget('Bad Slug', { surface: 'start' })).toBeNull()
    expect(templateStartTarget('work-log-form-template', { surface: 'hero' as never })).toBeNull()
    expect(templateStartTarget('', { surface: 'start' })).toBeNull()
  })
})

describe('homepage shelf fetch', () => {
  const page = readFileSync(resolve(__dirname, '../../pages/index.vue'), 'utf8')

  it('awaits the server fetch so useId() hydrates with the same ids', () => {
    // An unawaited useAsyncData that only prefetches on the server makes the
    // page an async boundary there alone, which shifts every useId() below it.
    expect(page).toMatch(/=\s*await useAsyncData\(\s*'home-template-shelf'/)
    expect(page).toMatch(/immediate:\s*import\.meta\.server/)
  })
})
