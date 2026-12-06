import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale, ownTemplateContentHe as templateContentHe } from '../support/template-content.js'

// `hasHebrewTemplateStructure` in pages/templates/[slug].vue gates the entire
// live form preview on `localizedTemplate.structure.properties`. When that is
// empty the page renders the "התצוגה המוכנה של התבנית עדיין לא זמינה" empty
// state instead of the form — on a page whose whole promise is "here is the
// form". These cases lock the two halves of the fix that removed it.
const HEBREW_LETTER_PATTERN = /[\u0590-\u05FF]/g
const LATIN_LETTER_PATTERN = /[A-Za-z]/g

function structureCopy(structure: any): string {
  return (structure?.properties ?? [])
    .map((property: any) => [property?.name, property?.title, property?.content]
      .filter((part: unknown) => typeof part === 'string')
      .join(' '))
    .join(' ')
    .replace(/<[^>]*>/g, ' ')
}

function isHebrew(text: string): boolean {
  const hebrew = (text.match(HEBREW_LETTER_PATTERN) || []).length
  return hebrew > 0 && hebrew >= (text.match(LATIN_LETTER_PATTERN) || []).length
}

// Curated Hebrew base structures whose catalog entry says nothing about
// `structure`. Before the fix the localizer blanked the structure outright, so
// every one of these shipped with a broken preview — including
// /templates/rental-agreement-form-template and /templates/termination-letter-template,
// which between them were the highest-traffic template pages on the site.
const INHERITED_PREVIEW_SLUGS = [
  'employment-confirmation-letter-template',
  'termination-letter-template',
  'form-501',
  'form-1345',
  'form-1346',
  'pest-control-log-form-template',
  'rental-agreement-form-template',
]

describe('localized template preview coverage', () => {
  it.each(INHERITED_PREVIEW_SLUGS)('inherits the curated Hebrew preview for %s', (slug) => {
    const base = (templatePageFallbacks as Record<string, any>)[slug]
    expect(base, `${slug} is missing from its local fallback`).toBeTruthy()
    expect(
      isHebrew(structureCopy(base.structure)),
      `${slug} no longer ships a curated Hebrew structure to inherit`,
    ).toBe(true)

    const localized: any = localizeTemplateForLocale(base, 'he')

    expect(localized?.structure?.properties?.length, `${slug} renders no form preview`).toBeGreaterThan(0)
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.language).toBe('he')
  })

  it('never inherits an English upstream preview onto a Hebrew page', () => {
    // The mirror image of the case above: an upstream OpnForm structure is
    // English, and an English form preview on a Hebrew landing page is worse
    // than none at all. The catalog slug below deliberately authors no
    // structure of its own.
    const fixtureSlug = 'client-inquiry-service-request-form-template'
    const localized: any = localizeTemplateForLocale(
      {
        slug: fixtureSlug,
        structure: {
          properties: [
            { name: 'Full Name', type: 'text' },
            { name: 'Email Address', type: 'email' },
          ],
        },
      },
      'he',
    )

    expect(structureCopy(localized?.structure)).not.toContain('Full Name')
  })

  it('authors every catalog preview in Hebrew', () => {
    const englishPreviews = Object.entries(templateContentHe as Record<string, any>)
      .filter(([, entry]) => entry?.structure?.properties?.length)
      .filter(([, entry]) => !isHebrew(structureCopy(entry.structure)))
      .map(([slug]) => slug)

    expect(englishPreviews, `catalog previews that are not Hebrew: ${englishPreviews.join(', ')}`).toEqual([])
  })

  it('never ships a catalog structure with no fields', () => {
    const empty = Object.entries(templateContentHe as Record<string, any>)
      .filter(([, entry]) => Object.prototype.hasOwnProperty.call(entry ?? {}, 'structure'))
      .filter(([, entry]) => !entry.structure?.properties?.length)
      .map(([slug]) => slug)

    expect(empty, `catalog structures with no properties: ${empty.join(', ')}`).toEqual([])
  })

  it('keeps every local template renderable as a Hebrew preview', () => {
    // Every template that ships its own curated fallback must survive
    // localization with a usable preview, whether the structure comes from the
    // catalog or is inherited from the fallback.
    const broken = Object.values(templatePageFallbacks as Record<string, any>)
      .filter(template => template?.slug && template?.structure?.properties?.length)
      .filter((template) => {
        const localized: any = localizeTemplateForLocale(template, 'he')
        return !localized?.structure?.properties?.length
      })
      .map(template => template.slug)

    expect(broken, `local templates with no Hebrew preview: ${broken.join(', ')}`).toEqual([])
  })
})
