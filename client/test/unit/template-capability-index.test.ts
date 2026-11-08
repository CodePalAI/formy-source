import { describe, expect, it } from 'vitest'
import { TEMPLATE_EXAMPLES } from '~/data/seo/calculated-fields.js'
import { pathIsInSitemapExclude } from '~/lib/seo/indexability-contract.js'
import { CAPABILITY_INDEX_DEPTH, CAPABILITY_TEMPLATE_LISTS, capabilityTemplateEvidence, capabilityTemplateIntro } from '~/lib/templates/capability-template-lists.js'
import { templateCapabilities } from '~/lib/templates/template-capabilities.js'
import { templateChipIds } from '~/lib/templates/template-capability-chips.js'
import { buildTemplateCapabilityIndex, localTemplatePage } from '~/lib/templates/template-capability-index.js'
import { readTemplateContentFiles, readTemplateCoverFiles } from '../../lib/templates/template-content-files.mjs'
import { buildTemplateCapabilityIndexModule } from '../../scripts/templates/template-catalog-vite-plugin.mjs'

/*
 * The reverse of the chips (SEO + GEO plan item #10): for each capability, the
 * gallery templates whose own form already uses it, which the capability
 * pages list. Every listed template must really use the capability, be a live
 * template page, and be one the page may present.
 */

const signature = (name: string, required = true) => ({ type: 'signature', name, required })
const owned = (slug: string, properties: object[], extra: object = {}) => [slug, {
  schema: 1,
  origin: 'formy',
  replaced: 'local_only',
  revamped_at: '2026-10-16',
  template: {
    slug, name: `תבנית ${slug}`, short_description: `תיאור ${slug}`, description: '<p>x</p>',
    types: [], industries: [`industry-${slug}`], related_templates: [], questions: [],
    structure: { language: 'he', layout_rtl: true, properties },
    ...extra,
  },
}]
const local = (slug: string, properties: object[], industry: string, extra: object = {}) => [slug, {
  schema: 1,
  he: { name: `תבנית ${slug}` },
  fallback: {
    slug, name: `local ${slug}`, short_description: 'תיאור', industries: [industry], structure: { properties }, ...extra,
  },
}]

describe('the capability index', () => {
  it('lists, best first, the templates whose form uses a capability, with the fields that do', () => {
    const files = new Map([
      local('plain-signature', [signature('חתימת הלקוח')], 'retail'),
      owned('owned-signature', [signature('חתימת המוסר'), signature('חתימת המקבל')]),
      local('video-signature', [signature('חתימה', false)], 'hr'),
      local('no-signature', [{ type: 'text', name: 'שם' }], 'retail'),
    ] as [string, object][])
    const index = buildTemplateCapabilityIndex(files, { videos: new Set(['video-signature']) })
    expect(index['signature-field'].map((entry: { slug: string }) => entry.slug))
      .toEqual(['owned-signature', 'video-signature', 'plain-signature'])
    expect(index['signature-field'][0]).toEqual({
      slug: 'owned-signature',
      name: 'תבנית owned-signature',
      description: 'תיאור owned-signature',
      evidence: { fields: ['חתימת המוסר', 'חתימת המקבל'], more: 0 },
    })
  })

  it('takes one template from each industry before a second from any, and stops at the limit', () => {
    const files = new Map([
      ...Array.from({ length: 6 }, (_, index) => local(`hr-${index}`, [signature('חתימה')], 'hr', { local_order: index })),
      local('retail-0', [signature('חתימה')], 'retail', { local_order: 10 }),
    ] as [string, object][])
    const slugs = buildTemplateCapabilityIndex(files, { limit: 3 })['signature-field'].map((entry: { slug: string }) => entry.slug)
    expect(slugs).toEqual(['hr-0', 'retail-0', 'hr-1'])
  })

  it('leaves out what a capability page may not present', () => {
    const files = new Map([
      local('form-101', [signature('חתימה')], 'hr'),
      local('unlisted', [signature('חתימה')], 'hr', { publicly_listed: false }),
      owned('with-payment', [{ type: 'payment', name: 'תשלום' }]),
      local('focused-only', [{ type: 'text', name: 'שם' }], 'hr', { structure: { presentation_style: 'focused', properties: [{ type: 'text' }] } }),
      ['api-overlay', { schema: 1, he: { name: 'x', structure: { properties: [{ name: 'חתימה' }] } } }],
    ] as [string, object][])
    const index = buildTemplateCapabilityIndex(files)
    expect(index['signature-field']).toBeUndefined()
    expect(index['payment-field']).toBeUndefined()
    expect(index['form-styles-and-pages']).toBeUndefined()
  })

  it('words a template\'s line from its evidence, and fills in the plan', () => {
    expect(capabilityTemplateEvidence('signature-field', { fields: ['חתימת המשכיר', 'חתימת השוכר'], more: 0 }))
      .toEqual({ label: 'שדות החתימה', text: 'חתימת המשכיר, חתימת השוכר' })
    expect(capabilityTemplateEvidence('file-upload', { fields: ['צילום'], more: 0 })).toEqual({ label: 'שדה הקבצים', text: 'צילום' })
    expect(capabilityTemplateEvidence('conditional-logic', { fields: ['א', 'ב', 'ג'], more: 2 }))
      .toEqual({ label: 'שאלות עם תנאי', text: 'א, ב, ג ועוד 2' })
    expect(capabilityTemplateEvidence('form-styles-and-pages', { pages: 4 })).toEqual({ label: 'עמודים בטופס', text: '4' })
    expect(capabilityTemplateEvidence('response-pdf', { pdf: ['show_on_thank_you', 'attach_to_owner_email'] }))
      .toEqual({ label: 'מה מוגדר', text: 'כפתור הורדה בעמוד התודה, צירוף ה-PDF להתראות האימייל' })
    expect(capabilityTemplateEvidence('bot-protection', {})).toBeNull()
    // A Drive line would promise a PDF in Drive that nothing uploads.
    expect(capabilityTemplateEvidence('response-pdf', { pdf: ['include_in_drive_upload'] })).toBeNull()
    expect(capabilityTemplateIntro('file-upload', { plan: 'לייט ומעלה' })).toContain('העלאת קבצים זמינה במסלולי לייט ומעלה.')
    expect(capabilityTemplateIntro('file-upload')).not.toContain('{plan}')
  })
})

describe('the capability index built from the real templates', () => {
  const files = readTemplateContentFiles()
  const index = buildTemplateCapabilityIndexModule(files, { covers: readTemplateCoverFiles() })

  it('lists only live template pages whose own form uses the capability', () => {
    for (const [capability, entries] of Object.entries(index) as [string, { slug: string }[]][]) {
      expect(entries.length, capability).toBeLessThanOrEqual(CAPABILITY_INDEX_DEPTH)
      for (const { slug } of entries) {
        expect(files.has(slug), slug).toBe(true)
        expect(pathIsInSitemapExclude(`/templates/${slug}`), slug).toBe(false)
        expect(slug, capability).not.toBe('form-101')
        const structure = localTemplatePage(slug, files.get(slug))?.structure
        expect(templateChipIds(structure), `${slug} does not use ${capability}`).toContain(capability)
      }
    }
  })

  it('has copy for every list a capability page renders', () => {
    for (const capability of ['signature-field', 'file-upload', 'conditional-logic', 'form-styles-and-pages', 'option-scores', 'response-pdf', 'bot-protection', 'repeatable-group', 'calculated-fields', 'read-only-prefill']) {
      expect(CAPABILITY_TEMPLATE_LISTS[capability]?.title, capability).toBeTruthy()
    }
  })

  it('picks up the four templates whose calculation /features/calculated-fields explains', () => {
    const slugs = index['calculated-fields'].map((entry: { slug: string }) => entry.slug).sort()
    expect(slugs).toEqual([
      'cash-register-reconciliation-form-template',
      'disc-survey-form-template',
      'price-quote-form-template',
      'purchase-order-form-template',
    ])
    // The page's worked examples quote templates that really calculate.
    for (const example of TEMPLATE_EXAMPLES) {
      expect(slugs, example.slug).toContain(example.slug)
      expect(templateCapabilities(localTemplatePage(example.slug, files.get(example.slug))?.structure)).toContain('calculated-fields')
    }
  })

  it('lists the price quote template, whose business details are locked, for /features/prefilled-links', () => {
    const entry = index['read-only-prefill'].find((candidate: { slug: string }) => candidate.slug === 'price-quote-form-template')
    expect(entry?.evidence.fields).toContain('פרטי העסק')
    expect(capabilityTemplateEvidence('read-only-prefill', entry.evidence)?.label).toBe('השדות הנעולים')
  })

  it('finds no template with an item list yet', () => {
    expect(index['repeatable-group']).toBeUndefined()
  })
})
