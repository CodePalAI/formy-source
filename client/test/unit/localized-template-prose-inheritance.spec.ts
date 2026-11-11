import { describe, expect, it } from 'vitest'
import { localizeTemplate } from '../../lib/templates/template-localization.js'
import templatePageFallbacks, { localizeTemplateForLocale } from '../support/template-content.js'
import { isOwnedTemplateSlug, legacyExample } from '../support/template-ownership.js'

// Each inheritance rule is shown on a template whose content file uses it. A
// Formy-owned template's file is its whole page and inherits nothing, so the
// example is a template that is not owned yet, and a rule no template uses any
// more skips.
const omitsProse = file => file.he && file.he.description === undefined && file.he.short_description === undefined
const CATALOG = legacyExample('form-501', file => file.he !== undefined)
const BARE = legacyExample('form-501', omitsProse)
const CURATED_BODY = legacyExample('form-501', file => omitsProse(file)
  && file.fallback?.description?.length > 1000 && file.fallback?.short_description?.length > 100)
const SEO_GAP = legacyExample('form-501', file => file.fallback && file.he
  && ['seo_title', 'seo_description', 'fill_cta_label', 'fill_cta_url'].every(key => file.he[key] === undefined))
const CATALOG_PROSE = legacyExample('work-log-form-template', file => file.fallback
  && typeof file.he?.description === 'string' && file.he.description.length > 100)
const RENTAL = 'rental-agreement-form-template'

// Formy renders Hebrew landing pages on top of
// `{ ...curated Hebrew fallback, ...upstream API record }`. The upstream OpnForm
// records are English, so the localizer must inherit the curated Hebrew body
// when the catalog says nothing about it, while still refusing to inherit
// English onto a Hebrew page.
describe('localized template prose inheritance', () => {
  it.each([false, true])('preserves author-created template content when publicly listed is %s', (publiclyListed) => {
    const authored = {
      id: 42,
      creator_id: 7,
      slug: 'my-own-template',
      publicly_listed: publiclyListed,
      name: 'My reusable feedback form',
      description: '<p>A description written by the author.</p>',
      short_description: 'The author controls this copy.',
      structure: { properties: [{ id: 'name', type: 'text', name: 'Your name' }] },
    }

    expect(localizeTemplateForLocale(authored, 'he')).toEqual(authored)
  })

  it.runIf(CATALOG)('does not replace author-created content with a similarly named catalog entry', () => {
    const authored = {
      creator_id: 7,
      slug: CATALOG,
      name: 'Author-owned template',
      description: '<p>My own content.</p>',
      structure: { properties: [{ id: 'name', type: 'text', name: 'Name' }] },
    }

    expect(localizeTemplateForLocale(authored, 'he')).toEqual(authored)
  })

  it('still excludes untranslated upstream and system catalog records', () => {
    expect(localizeTemplateForLocale({ slug: 'untranslated-catalog', creator_id: null }, 'he')).toBeNull()
    expect(localizeTemplateForLocale({
      slug: 'untranslated-catalog', creator_id: 7, from_prod: true,
    }, 'he')).toBeNull()
  })

  it.runIf(CURATED_BODY)('restores the curated Hebrew body when the catalog omits it', () => {
    // /templates/form-501 shipped to production with zero content sections, no
    // sub-title and an empty <meta name="description">: its catalog entry
    // carried only `name` and `questions`, and the localizer blanked the rest.
    const base = templatePageFallbacks[CURATED_BODY]

    const localized = localizeTemplateForLocale(base, 'he')

    expect(localized.description).toBe(base.description)
    expect(localized.short_description).toBe(base.short_description)
  })

  it.runIf(SEO_GAP)('inherits curated Hebrew SEO fields and CTAs when the catalog omits them', () => {
    const base = {
      ...templatePageFallbacks[SEO_GAP],
      seo_title: 'טופס 501 להורדה ומילוי מקוון',
      seo_description: 'הסבר בעברית על הורדת הטופס ומילוי הפרטים הנדרשים.',
      fill_cta_label: 'מילוי הטופס',
      fill_cta_url: '/forms/create/guest',
    }
    const localized = localizeTemplateForLocale(base, 'he')

    expect(localized.seo_title).toBe(base.seo_title)
    expect(localized.seo_description).toBe(base.seo_description)
    expect(localized.fill_cta_label).toBe(base.fill_cta_label)
    expect(localized.fill_cta_url).toBe(base.fill_cta_url)
  })

  it.runIf(SEO_GAP)('does not inherit English SEO metadata onto a Hebrew template page', () => {
    const localized = localizeTemplateForLocale({
      slug: SEO_GAP,
      seo_title: 'English form title',
      seo_description: 'English description',
    }, 'he')

    expect(localized.seo_title).toBe('')
    expect(localized.seo_description).toBe('')
  })

  // The chips belong to the rental agreement's legacy page package, which an
  // owned rental agreement does not render.
  it.runIf(!isOwnedTemplateSlug(RENTAL))('restores a curated body whose anchors the jump-link chips depend on', () => {
    const base = templatePageFallbacks[RENTAL]
    const localized = localizeTemplateForLocale(base, 'he')

    for (const anchor of ['rental-agreement-what-is', 'rental-agreement-when', 'rental-agreement-checklist']) {
      expect(localized.description).toContain(`id="${anchor}"`)
    }
  })

  it('refuses to inherit an English upstream body onto a Hebrew page', () => {
    // The live API records of upstream templates are English prose. When a
    // template's Hebrew content authors only a short_description, the body
    // must stay empty rather than fall back to the English upstream copy.
    //
    // This once ran against a real catalog slug that omitted `description`.
    // No page is in that state any more, and the last such file belonged to a
    // redirected page and was deleted, so the Hebrew content is a fixture:
    // the case guards the localizer, which caused a real production bug.
    const localized = localizeTemplate(
      {
        slug: 'warehouse-inventory-check-in-form-template',
        description: '<h2>Warehouse Inventory Check-In</h2><p>This template allows teams to record incoming stock.</p>',
        short_description: 'Record incoming stock efficiently.',
      },
      { name: 'טופס קליטת סחורה למחסן', short_description: 'תיעוד מהיר של סחורה נכנסת למחסן, ישירות מהנייד.' },
    )

    expect(localized.description).toBe('')
    // The Hebrew content owns short_description here, so its copy wins.
    expect(localized.short_description).not.toContain('Record incoming stock')
    expect(localized.short_description).toMatch(/[\u0590-\u05FF]/)
  })

  it.runIf(CATALOG_PROSE)('lets the catalog keep ownership when it does define the prose', () => {
    // The catalog entry authors its own Hebrew body, so a curated base must
    // not override it.
    const base = templatePageFallbacks[CATALOG_PROSE]
    const localized = localizeTemplateForLocale(
      { ...base, description: '<p>גוף בסיס שאסור שיוצג</p>' },
      'he',
    )

    expect(localized.description).not.toBe('<p>גוף בסיס שאסור שיוצג</p>')
    expect(localized.description.length).toBeGreaterThan(100)
  })

  it.runIf(BARE)('never returns null or undefined prose', () => {
    const localized = localizeTemplateForLocale({ slug: BARE }, 'he')
    expect(localized.description).toBe('')
    expect(localized.short_description).toBe('')
  })
})
