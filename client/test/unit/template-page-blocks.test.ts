import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  TEMPLATE_FIELD_OVERRIDES,
  TEMPLATE_PAGE_BLOCK_FIELDS,
  applyEnhancedConfigOverride,
  applyHowToOverride,
  applyStructuredDataOverride,
  ownedDefinedTermSet,
  ownedEnhancedConfig,
  ownedHowTo,
  ownedSectionsItemList,
} from '~/lib/templates/template-page-override.js'
import { validateTemplatePageOverride, visibleText } from '~/lib/templates/template-page-validation.js'
import { TEMPLATE_PAGE_FILE, readTemplatePageBlocks } from '../support/template-page-blocks.js'

// The page override's block fields (client/data/templates/README.md, "Page
// blocks"): quick_facts, page_sections, howto and glossary replace blocks a
// special-cased template already has, and add none to a template without them.
// An owned template has none of those blocks, and there the fields are its
// blocks.

const SLUG = 'synthetic-template-with-blocks'
const CANONICAL = `https://formy.co.il/templates/${SLUG}`
const TODAY = '2026-10-13'
const DESCRIPTION = [
  '<h2 id="sale-legal">הבסיס החוקי</h2>',
  '<p>לפי <strong>חוק המכר</strong> מעבירים את הבעלות ברשות הרישוי, ומציינים &quot;עיכוב&quot; אם יש.</p>',
  '<h2 id="sale-steps" title="שעבוד">שלבי המכירה</h2>',
  '<p>בודקים את הרכב ומשלמים.</p>',
].join('')

const blocks = () => ({
  quick_facts: [
    { label: 'למי זה מתאים', value: 'קונים ומוכרים של רכב יד שנייה.' },
    { label: 'מתי ממלאים', value: 'ביום העסקה, לפני העברת הבעלות.' },
  ],
  page_sections: [
    { id: 'sale-legal', name: 'הבסיס החוקי', description: 'מה קובע חוק המכר.' },
    { id: 'sale-steps', name: 'שלבי המכירה', description: 'מהבדיקה ועד התשלום.' },
  ],
  howto: {
    name: 'איך מוכרים רכב',
    description: 'שלושה צעדים מהבדיקה ועד העברת הבעלות.',
    steps: [
      { name: 'בודקים', text: 'בודקים את הרכב במכון.' },
      { name: 'חותמים', text: 'חותמים על ההסכם.', section: 'sale-legal' },
      { name: 'מעבירים בעלות', text: 'מעבירים את הבעלות ברשות הרישוי.' },
    ],
  },
  glossary: [
    { term: 'חוק המכר', definition: 'החוק שקובע את חובות המוכר והקונה.' },
    { term: 'עיכוב', definition: 'רישום שמונע העברת בעלות.' },
  ],
})

const errorsOf = (data: Record<string, unknown>, options: Record<string, unknown> = {}) =>
  validateTemplatePageOverride({ schema: 1, slug: SLUG, ...data }, { slug: SLUG, today: TODAY, description: DESCRIPTION, ...options }).errors

describe('page block fields', () => {
  it('are page fields, so an owned template may carry them too', () => {
    expect(TEMPLATE_PAGE_BLOCK_FIELDS).toEqual(['quick_facts', 'page_sections', 'howto', 'glossary'])
    expect(TEMPLATE_PAGE_BLOCK_FIELDS.filter(field => TEMPLATE_FIELD_OVERRIDES.includes(field))).toEqual([])
    expect(errorsOf(blocks())).toEqual([])
  })

  it('checks the quick facts', () => {
    expect(errorsOf({ quick_facts: [] })).toEqual(['quick_facts must be a non-empty array'])
    expect(errorsOf({ quick_facts: [{ label: 'א', value: 'ב', note: 'ג' }] })).toEqual(['quick_facts[0] has an unknown field "note"'])
    expect(errorsOf({ quick_facts: [{ label: 'א' }] })).toEqual(['quick_facts[0].value must be non-empty text'])
    expect(errorsOf({ quick_facts: [{ label: '<b>א</b>', value: 'ב' }] })).toEqual(['quick_facts[0].label must be plain text, without HTML'])
    expect(errorsOf({ quick_facts: [{ label: 'א'.repeat(31), value: 'ב' }] })).toEqual(['quick_facts[0].label is 31 characters; the limit is 30'])
    expect(errorsOf({ quick_facts: [{ label: 'א', value: 'ב' }, { label: 'א', value: 'ג' }] })).toEqual(['quick_facts[1] repeats a label'])
    expect(errorsOf({ quick_facts: Array.from({ length: 9 }, (_, index) => ({ label: `עובדה ${index}`, value: 'ב' })) }))
      .toEqual(['quick_facts has 9 entries; the limit is 8'])
  })

  it('takes section ids from the description', () => {
    const section = (id: unknown) => ({ page_sections: [{ id, name: 'שם', description: 'תיאור' }] })
    expect(errorsOf(section('#sale-legal'))).toEqual(['page_sections[0].id must be an element id from the description, such as "car-sale-legal", without "#"'])
    expect(errorsOf(section('sale-history'))).toEqual(['page_sections[0].id "sale-history" is not an id in the page\'s description'])
    // Without the description, the page drops a link to a missing id itself.
    expect(errorsOf(section('sale-history'), { description: null })).toEqual([])
    // The override's own description is the one the page shows.
    expect(errorsOf({ ...section('sale-history'), description: '<h2 id="sale-history">היסטוריה</h2>' })).toEqual([])
    expect(errorsOf({ page_sections: [...blocks().page_sections, blocks().page_sections[0]] })).toEqual(['page_sections[2].id is listed twice'])
    expect(errorsOf({ page_sections: [{ id: 'sale-legal', name: 'שם' }] })).toEqual(['page_sections[0].description must be non-empty text'])
  })

  it('checks the steps', () => {
    const { howto } = blocks()
    expect(errorsOf({ howto: [] })).toEqual(['howto must be an object with its steps'])
    expect(errorsOf({ howto: { ...howto, tool: [] } })).toEqual(['howto has an unknown field "tool"'])
    expect(errorsOf({ howto: { steps: howto.steps } })).toEqual([])
    expect(errorsOf({ howto: { steps: howto.steps.slice(0, 1) } })).toEqual(['howto.steps must list at least 2 entries'])
    expect(errorsOf({ howto: { steps: Array.from({ length: 13 }, () => howto.steps[0]) } })).toEqual(['howto.steps has 13 entries; the limit is 12'])
    expect(errorsOf({ howto: { ...howto, name: '' } })).toEqual(['howto.name must be non-empty text'])
    expect(errorsOf({ howto: { steps: [howto.steps[0], { ...howto.steps[1], section: 'sale-history' }] } }))
      .toEqual(['howto.steps[1].section "sale-history" is not an id in the page\'s description'])
    expect(errorsOf({ howto: { steps: [howto.steps[0], { name: 'שלב', text: 'א'.repeat(401) }] } }))
      .toEqual(['howto.steps[1].text is 401 characters; the limit is 400'])
  })

  it('defines only terms the page shows', () => {
    const term = (value: string) => ({ glossary: [{ term: value, definition: 'הגדרה.' }] })
    expect(errorsOf(term('חוק המכר'))).toEqual([])
    // Entities are decoded, and attribute values are not visible.
    expect(errorsOf(term('"עיכוב"'))).toEqual([])
    expect(errorsOf(term('שעבוד'))).toEqual(['glossary[0].term "שעבוד" does not appear on the page'])
    // The FAQ, the intro and the override's own blocks are on the page too.
    expect(errorsOf(term('שעבוד'), { questions: [{ question: 'מה זה שעבוד?', answer: '<p>רישום.</p>' }] })).toEqual([])
    expect(errorsOf({ ...term('שעבוד'), intro: 'בודקים שאין שעבוד על הרכב.' })).toEqual([])
    expect(errorsOf({ ...term('מכון'), howto: blocks().howto })).toEqual([])
    expect(errorsOf(term('שעבוד'), { description: null })).toEqual([])
    expect(errorsOf({ glossary: [...blocks().glossary, { term: 'חוק המכר', definition: 'שוב.' }] })).toEqual(['glossary[2] repeats a term'])
    expect(errorsOf({ glossary: [{ term: 'חוק המכר' }] })).toEqual(['glossary[0].definition must be non-empty text'])
  })

  it('need the steps\' name and description on an owned template', () => {
    const { howto } = blocks()
    const owned = { owned: true, description: null }
    expect(errorsOf({ howto: { steps: howto.steps } }, owned)).toEqual([
      'howto.name is required: an owned template\'s page has no HowTo of its own to take it from',
      'howto.description is required: an owned template\'s page has no HowTo of its own to take it from',
    ])
    expect(errorsOf({ howto: { ...howto, name: '' } }, owned)).toEqual(['howto.name must be non-empty text'])
    expect(errorsOf({ howto }, owned)).toEqual([])
  })

  it('say nothing the description says, on an owned template', () => {
    const once = 'repeats the description word for word; an owned template\'s page shows it beside the description, so say it in one place'
    // The third step is the description's own words, which only an owned
    // page shows beside it.
    expect(errorsOf(blocks())).toEqual([])
    expect(errorsOf(blocks(), { owned: true })).toEqual([`howto.steps[2].text ${once}`])
    expect(errorsOf(blocks(), { owned: true, description: null })).toEqual([])

    const fact = (label: string, value: string) => errorsOf({ quick_facts: [{ label, value }] }, { owned: true })
    // A label with its value counts at any length, punctuation and markup aside.
    expect(fact('שלבי המכירה', 'בודקים את הרכב')).toEqual([`quick_facts[0] ${once}`])
    // A value alone counts from four words.
    expect(fact('מה עושים', 'בודקים את הרכב ומשלמים.')).toEqual([`quick_facts[0] ${once}`])
    expect(fact('מה עושים', 'בודקים את הרכב')).toEqual([])
    // Whole words only: the description says "לפי", not "פי".
    expect(fact('קודם', 'פי חוק המכר מעבירים')).toEqual([])

    const { howto } = blocks()
    const summary = { ...howto, description: 'לפי חוק המכר מעבירים את הבעלות.', steps: howto.steps.slice(0, 2) }
    expect(errorsOf({ howto: summary }, { owned: true })).toEqual([`howto.description ${once}`])
  })

  it('reads the visible text of an HTML fragment', () => {
    expect(visibleText('<p>א&nbsp;&amp;&#1489;&#x5d2;</p><p title="ד">ה</p>')).toBe(' א &בג ה ')
  })
})

const config = () => ({
  title: 'בקצרה',
  ariaId: 'quick-facts-title',
  jumpLabel: 'ניווט מהיר',
  facts: [{ label: 'ישן', value: 'ישן' }],
  jumpLinks: [{ label: 'ישן', href: '#old' }],
  pageSections: [{ name: 'ישן', id: '#old', description: 'ישן' }],
})

const baseHowTo = () => ({
  '@type': 'HowTo',
  '@id': `${CANONICAL}#how-to-sell`,
  name: 'שם ישן',
  description: 'תיאור ישן',
  inLanguage: 'he-IL',
  totalTime: 'PT15M',
  supply: [{ '@type': 'HowToSupply', name: 'רישיון רכב' }],
  tool: [{ '@type': 'HowToTool', name: 'Formy' }],
  step: [{ '@type': 'HowToStep', name: 'ישן', text: 'ישן', url: `${CANONICAL}#old` }],
})

describe('applying page blocks', () => {
  it('replaces the quick facts and section navigation, and nothing else', () => {
    const override = blocks()
    expect(applyEnhancedConfigOverride(config(), override)).toEqual({
      ...config(),
      facts: override.quick_facts,
      jumpLinks: [{ label: 'הבסיס החוקי', href: '#sale-legal' }, { label: 'שלבי המכירה', href: '#sale-steps' }],
      pageSections: [
        { name: 'הבסיס החוקי', id: '#sale-legal', description: 'מה קובע חוק המכר.' },
        { name: 'שלבי המכירה', id: '#sale-steps', description: 'מהבדיקה ועד התשלום.' },
      ],
    })
    const { quick_facts: facts } = override
    expect(applyEnhancedConfigOverride(config(), { quick_facts: facts })).toEqual({ ...config(), facts })
  })

  it('adds no block a template lacks', () => {
    expect(applyEnhancedConfigOverride(null, blocks())).toBeNull()
    const factsOnly = { ...config(), jumpLinks: [], pageSections: [] }
    expect(applyEnhancedConfigOverride(factsOnly, { page_sections: blocks().page_sections })).toBe(factsOnly)
    expect(applyHowToOverride(null, blocks(), CANONICAL)).toBeNull()
    const noSteps = { ...baseHowTo(), step: [] }
    expect(applyHowToOverride(noSteps, blocks(), CANONICAL)).toBe(noSteps)
  })

  it('hands back its input when there is nothing to apply', () => {
    const base = config()
    expect(applyEnhancedConfigOverride(base, null)).toBe(base)
    expect(applyEnhancedConfigOverride(base, { intro: 'פתיח' })).toBe(base)
    const howTo = baseHowTo()
    expect(applyHowToOverride(howTo, { intro: 'פתיח' }, CANONICAL)).toBe(howTo)
  })

  it('replaces the steps and keeps what the template knows about the task', () => {
    const howTo = applyHowToOverride(baseHowTo(), blocks(), CANONICAL)
    expect(howTo).toEqual({
      ...baseHowTo(),
      name: 'איך מוכרים רכב',
      description: 'שלושה צעדים מהבדיקה ועד העברת הבעלות.',
      step: [
        { '@type': 'HowToStep', name: 'בודקים', text: 'בודקים את הרכב במכון.', url: `${CANONICAL}#howto-step-1` },
        { '@type': 'HowToStep', name: 'חותמים', text: 'חותמים על ההסכם.', url: `${CANONICAL}#sale-legal` },
        { '@type': 'HowToStep', name: 'מעבירים בעלות', text: 'מעבירים את הבעלות ברשות הרישוי.', url: `${CANONICAL}#howto-step-3` },
      ],
    })
    const { steps } = blocks().howto
    expect(applyHowToOverride(baseHowTo(), { howto: { steps } }, CANONICAL)).toMatchObject({ name: 'שם ישן', description: 'תיאור ישן' })
  })

  it('puts the blocks in the structured data nodes the page already has', () => {
    const override = blocks()
    const context = { canonicalUrl: CANONICAL, howToId: `${CANONICAL}#how-to-sell` }
    const sections = { '@type': 'ItemList', '@id': `${CANONICAL}#sections`, name: 'נושאים', numberOfItems: 1, itemListOrder: 'https://schema.org/ItemListOrderAscending', itemListElement: [] }
    expect(applyStructuredDataOverride(sections, override, context)).toEqual({
      ...sections,
      numberOfItems: 2,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'הבסיס החוקי', url: `${CANONICAL}#sale-legal`, description: 'מה קובע חוק המכר.' },
        { '@type': 'ListItem', position: 2, name: 'שלבי המכירה', url: `${CANONICAL}#sale-steps`, description: 'מהבדיקה ועד התשלום.' },
      ],
    })
    expect(applyStructuredDataOverride(baseHowTo(), override, context)).toEqual(applyHowToOverride(baseHowTo(), override, CANONICAL))
    const setId = `${CANONICAL}#car-sale-glossary`
    const glossary = { '@type': 'DefinedTermSet', '@id': setId, name: 'מילון', inLanguage: 'he-IL', hasDefinedTerm: [] }
    expect(applyStructuredDataOverride(glossary, override, context)).toEqual({
      ...glossary,
      hasDefinedTerm: [
        { '@type': 'DefinedTerm', '@id': `${setId}-term-1`, name: 'חוק המכר', description: 'החוק שקובע את חובות המוכר והקונה.', inDefinedTermSet: setId },
        { '@type': 'DefinedTerm', '@id': `${setId}-term-2`, name: 'עיכוב', description: 'רישום שמונע העברת בעלות.', inDefinedTermSet: setId },
      ],
    })
  })

  it('leaves every other node as it was', () => {
    const override = blocks()
    const context = { canonicalUrl: CANONICAL, howToId: `${CANONICAL}#how-to-sell` }
    const nodes = [
      { '@type': 'ItemList', '@id': `${CANONICAL}#related`, itemListElement: [] },
      { ...baseHowTo(), '@id': `${CANONICAL}#how-to-other` },
      { '@type': 'WebPage', '@id': CANONICAL },
      { '@type': 'FAQPage', '@id': `${CANONICAL}#faq`, mainEntity: [] },
    ]
    for (const node of nodes) expect(applyStructuredDataOverride(node, override, context)).toBe(node)
    const sections = { '@type': 'ItemList', '@id': `${CANONICAL}#sections`, itemListElement: [] }
    expect(applyStructuredDataOverride(sections, { intro: 'פתיח' }, context)).toBe(sections)
    expect(applyStructuredDataOverride(baseHowTo(), override, { canonicalUrl: CANONICAL })).toEqual(baseHowTo())
  })
})

describe('an owned template\'s blocks', () => {
  // An owned template's page has none of [slug].vue's blocks: its page
  // override's fields are its blocks, titled from the template's name.
  const context = { canonicalUrl: CANONICAL, name: 'הסכם מכר רכב' }

  it('make the quick facts and the section navigation', () => {
    const override = blocks()
    const owned = ownedEnhancedConfig(override, context)
    expect(owned).toEqual({
      title: 'הסכם מכר רכב בקצרה',
      ariaId: 'template-quick-facts-title',
      jumpLabel: 'הסכם מכר רכב - ניווט מהיר',
      facts: override.quick_facts,
      jumpLinks: [{ label: 'הבסיס החוקי', href: '#sale-legal' }, { label: 'שלבי המכירה', href: '#sale-steps' }],
      pageSections: [
        { name: 'הבסיס החוקי', id: '#sale-legal', description: 'מה קובע חוק המכר.' },
        { name: 'שלבי המכירה', id: '#sale-steps', description: 'מהבדיקה ועד התשלום.' },
      ],
    })
    // The entries are those a special-cased template's blocks get from the same fields.
    expect(applyEnhancedConfigOverride(owned, override)).toEqual(owned)
    expect(ownedEnhancedConfig({ quick_facts: override.quick_facts }, context))
      .toMatchObject({ facts: override.quick_facts, jumpLinks: [], pageSections: [] })
    expect(ownedEnhancedConfig({ page_sections: override.page_sections }, context)).toMatchObject({ facts: [] })
    expect(ownedEnhancedConfig({ howto: override.howto, glossary: override.glossary }, context)).toBeNull()
    expect(ownedEnhancedConfig(null, context)).toBeNull()
  })

  it('make the page\'s one HowTo', () => {
    const override = blocks()
    expect(ownedHowTo(override, context)).toEqual({
      '@type': 'HowTo',
      '@id': `${CANONICAL}#howto`,
      name: 'איך מוכרים רכב',
      description: 'שלושה צעדים מהבדיקה ועד העברת הבעלות.',
      inLanguage: 'he-IL',
      mainEntityOfPage: { '@id': `${CANONICAL}#webpage` },
      step: applyHowToOverride(baseHowTo(), override, CANONICAL).step,
    })
    expect(ownedHowTo({ quick_facts: override.quick_facts }, context)).toBeNull()
    expect(ownedHowTo(override, { name: context.name })).toBeNull()
  })

  it('make the sections list and the glossary, each from its own field', () => {
    const override = blocks()
    const sections = ownedSectionsItemList(override, context)
    expect(sections).toEqual({
      '@type': 'ItemList',
      '@id': `${CANONICAL}#sections`,
      name: 'נושאי המדריך - הסכם מכר רכב',
      numberOfItems: 2,
      itemListOrder: 'https://schema.org/ItemListOrderAscending',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'הבסיס החוקי', url: `${CANONICAL}#sale-legal`, description: 'מה קובע חוק המכר.' },
        { '@type': 'ListItem', position: 2, name: 'שלבי המכירה', url: `${CANONICAL}#sale-steps`, description: 'מהבדיקה ועד התשלום.' },
      ],
    })
    const setId = `${CANONICAL}#glossary`
    const glossary = ownedDefinedTermSet(override, context)
    expect(glossary).toEqual({
      '@type': 'DefinedTermSet',
      '@id': setId,
      name: 'מילון מונחים - הסכם מכר רכב',
      inLanguage: 'he-IL',
      hasDefinedTerm: [
        { '@type': 'DefinedTerm', '@id': `${setId}-term-1`, name: 'חוק המכר', description: 'החוק שקובע את חובות המוכר והקונה.', inDefinedTermSet: setId },
        { '@type': 'DefinedTerm', '@id': `${setId}-term-2`, name: 'עיכוב', description: 'רישום שמונע העברת בעלות.', inDefinedTermSet: setId },
      ],
    })
    // The page passes every node through applyStructuredDataOverride too.
    for (const node of [sections, glossary, ownedHowTo(override, context)]) {
      expect(applyStructuredDataOverride(node, override, { canonicalUrl: CANONICAL })).toEqual(node)
    }
    expect(ownedSectionsItemList({ glossary: override.glossary }, context)).toBeNull()
    expect(ownedDefinedTermSet({ page_sections: override.page_sections }, context)).toBeNull()
  })
})

describe('the blocks a special-cased template has', () => {
  const blocks = readTemplatePageBlocks()
  const of = (slug: string) => [...(blocks.get(slug) ?? [])].sort()

  it('are read from the page itself', () => {
    const all = ['glossary', 'howto', 'page_sections', 'quick_facts']
    expect(of('committee-election-protocol-form-template')).toEqual(all)
    expect(of('form-119')).toEqual(all)
    expect(of('car-sale-agreement-form-template')).toEqual(all)
    expect(of('form-101')).toEqual(['howto', 'page_sections', 'quick_facts'])
    expect(of('joint-account-opening-form-template')).toEqual(['howto'])
    expect(of('course-evaluation-survey-template')).toEqual(['page_sections', 'quick_facts'])
    expect(of(SLUG)).toEqual([])
  })

  it('cover the special-cased templates', () => {
    // Lower bounds rather than counts: a template may lose its special case,
    // but a reader that stops finding them fails here.
    const count = (field: string) => [...blocks.values()].filter(set => set.has(field)).length
    // 30 since 2026-11-26, when the US-only templates and their special cases retired.
    expect(count('quick_facts')).toBeGreaterThanOrEqual(30)
    expect(count('page_sections')).toBeGreaterThanOrEqual(30)
    expect(count('howto')).toBeGreaterThanOrEqual(30)
    expect(count('glossary')).toBeGreaterThanOrEqual(8)
  })

  it('fail loudly when the page changes shape', () => {
    expect(() => readTemplatePageBlocks('<script setup>\n</script>')).toThrow(/no longer has/)
  })

  it('give each glossary term an @id with one fragment', () => {
    // A term's @id extends its set's `${canonical}#<x>-glossary`, and a second
    // "#" inside a fragment is not a valid IRI (RFC 3986).
    const source = readFileSync(TEMPLATE_PAGE_FILE, 'utf8')
    const bases = [...source.matchAll(/const (\w+) = `\$\{templateCanonicalUrl\.value\}#/g)].map(match => match[1])
    expect(bases.length).toBeGreaterThanOrEqual(9)
    for (const base of new Set(bases)) expect(source).not.toContain(`\${${base}}#`)
    expect(source).not.toMatch(/\$\{templateCanonicalUrl\.value\}#[^`#\s]*#/)
  })
})
