import { describe, expect, it } from 'vitest'
import {
  SEO_TITLE,
  brandingCreditDescription,
  SEO_DESCRIPTION,
  buildSeoChecklist,
  computeSeoScore,
  gradeOgImage,
  measureField,
  isFormIndexable,
  resolveFormSeo,
  resolveFormSeoLocale,
  resolveMetaDescription,
  stripHtml,
  suggestSeoFromForm,
  truncateAtWord,
} from '../../lib/seo/form-seo.js'

const context = {
  appUrl: 'https://formy.co.il',
  appName: 'Formy',
}

const baseForm = {
  title: 'טופס יצירת קשר',
  slug: 'contact-us',
  share_url: 'https://formy.co.il/forms/contact-us',
  visibility: 'public',
  can_be_indexed: true,
  seo_meta: {},
}

describe('stripHtml', () => {
  it('flattens rich-text markup into a single line', () => {
    expect(stripHtml('<p>שורה ראשונה</p><p>שורה שנייה</p>')).toBe('שורה ראשונה שורה שנייה')
  })

  it('decodes the entities a rich-text editor emits', () => {
    expect(stripHtml('<p>Tom&nbsp;&amp;&nbsp;Jerry</p>')).toBe('Tom & Jerry')
  })

  it('separates list items rather than gluing their words together', () => {
    expect(stripHtml('<ul><li>אחד</li><li>שתיים</li></ul>')).toBe('אחד שתיים')
  })

  it('drops script and style bodies instead of reading them out as copy', () => {
    expect(stripHtml('<p>שלום</p><script>alert("x")</script><style>.a{color:red}</style>'))
      .toBe('שלום')
  })

  it('returns an empty string for non-strings', () => {
    expect(stripHtml(null)).toBe('')
    expect(stripHtml(undefined)).toBe('')
  })
})

describe('truncateAtWord', () => {
  it('cuts on a word boundary', () => {
    expect(truncateAtWord('one two three four', 12)).toBe('one two')
  })

  it('leaves a short string untouched', () => {
    expect(truncateAtWord('short', 30)).toBe('short')
  })

  it('falls back to a hard cut when the boundary would throw the string away', () => {
    // The only space is at index 1, well below the 50% guard.
    expect(truncateAtWord('a bbbbbbbbbbbbbbbbbbbb', 10)).toBe('a bbbbbbbb')
  })
})

describe('measureField', () => {
  it('reports an empty field', () => {
    expect(measureField('', SEO_TITLE)).toMatchObject({ status: 'empty', length: 0, percent: 0 })
  })

  it('grades the sweet spot as good', () => {
    expect(measureField('x'.repeat(45), SEO_TITLE).status).toBe('good')
  })

  it('grades the "fill from form" suggestion as good, not too short', () => {
    // The panel must not flag its own suggestion — a Hebrew form name plus the
    // brand suffix lands in the low twenties.
    const suggestion = suggestSeoFromForm({ title: 'טופס משוב לקוחות' }, context)

    expect(measureField(suggestion.page_title, SEO_TITLE).status).toBe('good')
  })

  it('warns below the useful minimum', () => {
    expect(measureField('x'.repeat(10), SEO_TITLE).status).toBe('short')
  })

  it('warns past the truncation point but still allows saving', () => {
    const meter = measureField('x'.repeat(80), SEO_TITLE)
    expect(meter.status).toBe('long')
    expect(meter.isValid).toBe(true)
  })

  it('flags a value past the hard cap the API enforces', () => {
    const meter = measureField('x'.repeat(SEO_TITLE.hardMax + 1), SEO_TITLE)
    expect(meter.status).toBe('over')
    expect(meter.isValid).toBe(false)
  })

  it('caps the progress percentage at 100', () => {
    expect(measureField('x'.repeat(400), SEO_DESCRIPTION).percent).toBe(100)
  })
})

describe('resolveMetaDescription', () => {
  it('prefers the custom SEO description', () => {
    expect(resolveMetaDescription('מותאם', '<p>של הטופס</p>')).toBe('מותאם')
  })

  it('falls back to the form description, flattened out of rich text', () => {
    expect(resolveMetaDescription(null, '<p>שורה אחת</p><p>שורה שתיים</p>'))
      .toBe('שורה אחת שורה שתיים')
  })

  it('returns null when there is nothing to emit, so no tag is rendered', () => {
    // `pages/forms/[slug]/index.vue` passes this straight into unhead, where a
    // null flat-meta value removes the tag. An invented default here would put
    // Formy marketing copy under a stranger's contact form.
    expect(resolveMetaDescription(null, null)).toBeNull()
    expect(resolveMetaDescription('  ', '<p>  </p>')).toBeNull()
  })

  it('keeps a very long form description inside the meta budget', () => {
    const result = resolveMetaDescription(null, `<p>${'מילה '.repeat(200)}</p>`)

    expect(result.length).toBeLessThanOrEqual(SEO_DESCRIPTION.hardMax)
  })
})

describe('resolveFormSeo', () => {
  it('prefers the custom meta over every fallback', () => {
    const resolved = resolveFormSeo({
      ...baseForm,
      cover_picture: 'https://cdn.test/cover.png',
      seo_meta: {
        page_title: 'כותרת מותאמת',
        page_description: 'תיאור מותאם',
        page_thumbnail: 'https://cdn.test/og.png',
      },
    }, context)

    expect(resolved).toMatchObject({
      title: 'כותרת מותאמת',
      titleSource: 'custom',
      description: 'תיאור מותאם',
      descriptionSource: 'custom',
      image: 'https://cdn.test/og.png',
      imageSource: 'custom',
    })
  })

  it('falls back to the form title with the brand suffix', () => {
    const resolved = resolveFormSeo(baseForm, context)

    expect(resolved.title).toBe('טופס יצירת קשר - Formy')
    expect(resolved.titleSource).toBe('form')
  })

  it('falls back to the form description before the Formy credit', () => {
    expect(resolveFormSeo({ ...baseForm, description: '<p>תיאור הטופס</p>' }, context))
      .toMatchObject({ description: 'תיאור הטופס', descriptionSource: 'form' })
  })

  it('gives a branded form with no description the short Formy credit, in its language', () => {
    expect(resolveFormSeo(baseForm, context))
      .toMatchObject({ description: 'טופס מקוון · נוצר עם Formy', descriptionSource: 'branding' })
    expect(resolveFormSeo({ ...baseForm, language: 'ar' }, context).description)
      .toBe('Online form · Made with Formy')
    // The respondent's language follows the form's own copy, not a stale
    // `language` default: an English form marked `he` is shown in English.
    expect(resolveFormSeo({ ...baseForm, language: 'he', title: 'Product feedback survey' }, context))
      .toMatchObject({ description: 'Online form · Made with Formy', descriptionSource: 'branding' })
    expect(resolveFormSeo(baseForm, { ...context, appName: 'Acme Forms' }).description)
      .toBe('טופס מקוון · נוצר עם Acme Forms')
  })

  it('never puts the credit on a white-label form', () => {
    // A paid form with branding removed emits no description tag at all
    // rather than a line about the tool.
    expect(resolveFormSeo({ ...baseForm, no_branding: true }, context))
      .toMatchObject({ description: '', descriptionSource: 'none' })
    expect(brandingCreditDescription({ ...baseForm, no_branding: true })).toBeNull()
    expect(brandingCreditDescription(null)).toBeNull()
  })

  it('does not credit a form that never loaded', () => {
    // pages/forms/[slug]/index.vue resolves `{ seo_meta: {} }` while a form is
    // missing or unavailable, which may be a white-label custom domain.
    expect(brandingCreditDescription({ seo_meta: {} })).toBeNull()
    expect(resolveFormSeo({ seo_meta: {} }, context).descriptionSource).toBe('none')
  })

  it('never replaces the owner\'s own words with the credit', () => {
    expect(resolveFormSeo({ ...baseForm, seo_meta: { page_description: 'תיאור מותאם' } }, context).description)
      .toBe('תיאור מותאם')
    expect(resolveFormSeo({ ...baseForm, description: '<p>שלנו</p>' }, context).description)
      .toBe('שלנו')
  })

  it('falls back to the cover picture before the default image', () => {
    const resolved = resolveFormSeo({ ...baseForm, cover_picture: 'https://cdn.test/cover.png' }, context)

    expect(resolved.image).toBe('https://cdn.test/cover.png')
    expect(resolved.imageSource).toBe('cover')
  })

  it('uses the default image when the form has nothing', () => {
    expect(resolveFormSeo(baseForm, context).imageSource).toBe('default')
  })

  it('treats a PHP-style empty array seo_meta as empty', () => {
    const resolved = resolveFormSeo({ ...baseForm, seo_meta: [] }, context)

    expect(resolved.titleSource).toBe('form')
  })

  it('derives the display url from the share url', () => {
    const resolved = resolveFormSeo(baseForm, context)

    expect(resolved.domain).toBe('formy.co.il')
    expect(resolved.displayUrl).toBe('formy.co.il/forms/contact-us')
  })

  it('uses the custom domain when one is set', () => {
    const resolved = resolveFormSeo({ ...baseForm, custom_domain: 'forms.acme.co.il' }, context)

    expect(resolved.domain).toBe('forms.acme.co.il')
    expect(resolved.shareUrl).toBe('https://forms.acme.co.il/forms/contact-us')
  })

  it('normalizes a custom origin without doubling its scheme or retaining a path', () => {
    expect(resolveFormSeo({
      ...baseForm,
      custom_domain: 'https://forms.acme.co.il/',
    }, context).shareUrl).toBe('https://forms.acme.co.il/forms/contact-us')
  })

  it('encodes a Unicode slug without adding tracking or prefill parameters', () => {
    expect(resolveFormSeo({
      ...baseForm,
      slug: 'טופס-הרשמה',
      share_url: 'https://formy.co.il/forms/stale?email=respondent@example.test',
    }, context).shareUrl).toBe(`https://formy.co.il/forms/${encodeURIComponent('טופס-הרשמה')}`)
  })

  it('keeps the domain and the url on the same generation of the form', () => {
    // `share_url` is appended by the server from the *persisted* domain, so
    // preferring it would show the newly picked host next to the old URL.
    const resolved = resolveFormSeo({
      ...baseForm,
      custom_domain: 'forms.acme.co.il',
      share_url: 'https://formy.co.il/forms/contact-us',
    }, context)

    expect(resolved.shareUrl).toBe('https://forms.acme.co.il/forms/contact-us')
    expect(resolved.displayUrl).toBe('forms.acme.co.il/forms/contact-us')
  })

  describe('public form indexability', () => {
    it.each([true, 1, '1'])('requires an explicit indexing opt-in (%s)', (canBeIndexed) => {
      expect(isFormIndexable({ ...baseForm, can_be_indexed: canBeIndexed })).toBe(true)
    })

    it.each([false, 0, '0', 'false', null, undefined])('does not treat %s as consent', (canBeIndexed) => {
      expect(isFormIndexable({ ...baseForm, can_be_indexed: canBeIndexed })).toBe(false)
    })

    it.each([
      { visibility: 'private' },
      { visibility: 'draft' },
      { visibility: 'closed' },
      { visibility: undefined },
      { is_closed: true },
      { max_number_of_submissions_reached: true },
      { is_password_protected: true },
      { has_password: true, is_password_protected: false },
      { password: 'set-in-editor' },
    ])('keeps unavailable or restricted forms out of search: %j', (state) => {
      const form = { ...baseForm, ...state }
      expect(isFormIndexable(form)).toBe(false)
      expect(resolveFormSeo(form, context).indexable).toBe(false)
    })
  })

  describe('public form social locale', () => {
    it.each([
      ['he', 'he_IL'],
      ['en', 'en_US'],
      ['en-GB', 'en_GB'],
      ['pt_BR', 'pt_BR'],
      ['ar', 'ar_EG'],
      ['fr', 'fr_FR'],
    ])('uses the respondent language %s instead of the marketing locale', (language, expected) => {
      expect(resolveFormSeoLocale(language)).toBe(expected)
    })

    it('omits an invalid or unknown locale rather than claiming Hebrew', () => {
      expect(resolveFormSeoLocale('not a locale')).toBeNull()
      expect(resolveFormSeoLocale(null)).toBeNull()
    })

    it('preserves a configured region without overriding the rendered content’s language', () => {
      expect(resolveFormSeoLocale('en', 'en-GB')).toBe('en_GB')
      expect(resolveFormSeoLocale('zh', 'zh-TW')).toBe('zh_TW')
      expect(resolveFormSeoLocale('he', 'en-GB')).toBe('he_IL')
      expect(resolveFormSeoLocale('he', 'not a locale')).toBe('he_IL')
    })
  })

  it('tracks an edited slug immediately', () => {
    const resolved = resolveFormSeo({ ...baseForm, slug: 'renamed-form' }, context)

    expect(resolved.shareUrl).toBe('https://formy.co.il/forms/renamed-form')
  })
})

describe('gradeOgImage', () => {
  it('accepts the canonical 1200x630 frame', () => {
    expect(gradeOgImage({ width: 1200, height: 630 }).status).toBe('ok')
  })

  it('flags a square image as a crop risk', () => {
    expect(gradeOgImage({ width: 800, height: 800 }).status).toBe('ratio')
  })

  it('flags a correctly-shaped but tiny image', () => {
    expect(gradeOgImage({ width: 382, height: 200 }).status).toBe('small')
  })

  it('says nothing when dimensions are unknown', () => {
    expect(gradeOgImage()).toBeNull()
    expect(gradeOgImage({ width: 0, height: 0 })).toBeNull()
  })
})

describe('buildSeoChecklist', () => {
  const byId = (form, extra = {}) => Object.fromEntries(
    buildSeoChecklist(form, { ...context, ...extra }).map(item => [item.id, item.status]),
  )

  it('marks everything to do on a bare form', () => {
    expect(byId(baseForm)).toMatchObject({
      title: 'todo',
      description: 'todo',
      thumbnail: 'todo',
      favicon: 'todo',
      indexable: 'done',
    })
  })

  it('marks a well-filled form as done', () => {
    const statuses = byId({
      ...baseForm,
      seo_meta: {
        page_title: 'כ'.repeat(45),
        page_description: 'ת'.repeat(140),
        page_thumbnail: 'https://cdn.test/og.png',
        page_favicon: 'https://cdn.test/favicon.png',
      },
    }, { imageDimensions: { width: 1200, height: 630 } })

    expect(statuses).toMatchObject({
      title: 'done',
      description: 'done',
      thumbnail: 'done',
      favicon: 'done',
    })
  })

  it('warns when the share image is only inherited from the cover picture', () => {
    expect(byId({ ...baseForm, cover_picture: 'https://cdn.test/cover.png' }).thumbnail).toBe('warn')
  })

  it('warns when the uploaded share image would be cropped', () => {
    const statuses = byId(
      { ...baseForm, seo_meta: { page_thumbnail: 'https://cdn.test/square.png' } },
      { imageDimensions: { width: 900, height: 900 } },
    )

    expect(statuses.thumbnail).toBe('warn')
  })

  it('warns when the form is hidden from search engines', () => {
    expect(byId({ ...baseForm, can_be_indexed: false }).indexable).toBe('warn')
  })
})

describe('computeSeoScore', () => {
  it('ignores advisory items so favicon and indexing never drag the score', () => {
    const checklist = buildSeoChecklist({ ...baseForm, can_be_indexed: false }, context)

    expect(computeSeoScore(checklist)).toMatchObject({ score: 0, done: 0, total: 3 })
  })

  it('counts a warn as half credit', () => {
    expect(computeSeoScore([
      { id: 'a', status: 'done', weight: 1 },
      { id: 'b', status: 'warn', weight: 1 },
    ]).score).toBe(75)
  })

  it('reaches 100 when every weighted check passes', () => {
    const checklist = buildSeoChecklist({
      ...baseForm,
      seo_meta: {
        page_title: 'כ'.repeat(45),
        page_description: 'ת'.repeat(140),
        page_thumbnail: 'https://cdn.test/og.png',
      },
    }, { ...context, imageDimensions: { width: 1200, height: 630 } })

    expect(computeSeoScore(checklist).score).toBe(100)
  })

  it('handles an empty checklist', () => {
    expect(computeSeoScore([])).toMatchObject({ score: 0, total: 0 })
  })
})

describe('suggestSeoFromForm', () => {
  it('appends the brand when the result still fits the title budget', () => {
    expect(suggestSeoFromForm({ title: 'טופס יצירת קשר' }, context).page_title)
      .toBe('טופס יצירת קשר | Formy')
  })

  it('drops the brand rather than overflow the budget', () => {
    const suggestion = suggestSeoFromForm({ title: 'מ'.repeat(58) }, context)

    expect(suggestion.page_title).not.toContain('Formy')
    expect(suggestion.page_title.length).toBeLessThanOrEqual(SEO_TITLE.recommendedMax)
  })

  it('flattens and trims the rich-text description', () => {
    const suggestion = suggestSeoFromForm({
      title: 'כותרת',
      description: `<p>${'מילה '.repeat(60)}</p>`,
    }, context)

    expect(suggestion.page_description).not.toContain('<')
    expect(suggestion.page_description.length).toBeLessThanOrEqual(SEO_DESCRIPTION.recommendedMax)
  })

  it('suggests nothing it cannot derive', () => {
    expect(suggestSeoFromForm({}, { appName: 'Formy' })).toEqual({})
  })

  it('does not invent a description when the form has none', () => {
    expect(suggestSeoFromForm({ title: 'טופס' }, context)).not.toHaveProperty('page_description')
  })
})
