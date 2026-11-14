import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { TOMER_GAL } from '~/data/authors.js'
import { STANDING_APPROVAL } from '~/data/editorial/standing-approval.js'
import {
  assessPage,
  briefDisagreements,
  capabilityIndex,
  KNOWN_APPROVALS,
  provenanceProblems,
  redundantCodeCapabilities,
  STALE_AFTER_DAYS,
} from '~/lib/seo/page-provenance.js'
import { templateCapabilities, templateSettingCapabilities } from '~/lib/templates/template-capabilities.js'
import { ENTRY_PARSERS, withoutProvenance } from '../../scripts/seo/lastmod-entry-parsers.mjs'
import { capabilityDirectoryProvenance, readBriefFrontMatter } from '../../scripts/seo/page-provenance-inventory.mjs'
import { buildDriftReport, main, renderMarkdown } from '../../scripts/seo/provenance-drift-report.mjs'
import { blogReviewRevision } from '../../scripts/blog-content-review.mjs'

/*
 * Page provenance (SEO + GEO plan item #2): each marketing page records the
 * capabilities its claims depend on, when they were last checked against
 * production, its author and its approval, and a weekly report lists the
 * drift. Only the tooling is tested here, on fixtures. Whether a page has a
 * record, whether it still names a live capability, whether its check is
 * recent: that is the report's business, never a test's. The owner chose
 * non-blocking editorial checks (2026-10-12), so nothing here may fail
 * because a page, a brief or the product changed.
 */

const APPROVAL = STANDING_APPROVAL.approval
const valid = (overrides: Record<string, unknown> = {}) => ({
  capabilities: ['webhook'],
  lastVerified: '2026-10-16',
  author: TOMER_GAL.id,
  approvedBy: APPROVAL,
  ...overrides,
})

const fixtureIndex = () => capabilityIndex({
  manifest: [
    { id: 'webhook', summary: { en: 'Webhook' } },
    { id: 'custom-domain', gates: [{ limit: 'custom_domains', closed: 'x' }, { deployment: 'custom_domains', closed: 'y' }] },
    { id: 'repeatable-group', gates: [] },
    { id: 'captcha', gates: [] },
  ],
  directoryRows: [
    { id: 'repeatable-group', manifest: 'repeatable-group', gates: [], planGates: [{ feature: 'repeatable_groups' }, { deployment: 'repeatable_groups' }] },
    { id: 'bot-protection', manifest: 'captcha', gates: [], name: 'הגנה מבוטים' },
    { id: 'file-upload', manifest: null, gates: [{ feature: 'file_upload' }], evidence: ['client/components/forms/heavy/FileInput.vue'], name: 'העלאת קבצים' },
    { id: 'removed-entry', manifest: 'removed-entry', gates: [], name: 'שורה ישנה' },
  ],
  codeCapabilities: [
    { id: 'payment-field', name: 'Payment block', gates: [{ deployment: 'payments' }], evidence: [] },
    { id: 'webhook', name: 'a code entry the manifest now records', gates: [] },
  ],
})

describe('a provenance record', () => {
  it('is exactly four fields: capabilities, lastVerified, author, approvedBy', () => {
    expect(provenanceProblems(valid(), { today: '2026-10-16' })).toEqual([])
    expect(provenanceProblems(valid({ lastVerified: null }), { today: '2026-10-16' })).toEqual([])
    expect(provenanceProblems(valid({ capabilities: [] }), { today: '2026-10-16' })).toEqual([])

    const { author: _author, ...withoutAuthor } = valid()
    expect(provenanceProblems(withoutAuthor)).toContain('missing `author`')
    expect(provenanceProblems(valid({ reviewedBy: 'Tomer Gal' }))).toContain('unknown field `reviewedBy`')
    expect(provenanceProblems(null)).toEqual(['no provenance record'])
  })

  it('names capabilities by kebab-case id, each once', () => {
    expect(provenanceProblems(valid({ capabilities: 'webhook' }))).toContain('`capabilities` is not a list')
    expect(provenanceProblems(valid({ capabilities: ['Webhook'] })).join()).toContain('is not a kebab-case id')
    expect(provenanceProblems(valid({ capabilities: ['webhook', 'webhook'] }))).toContain('`capabilities` names an id twice')
  })

  it('dates a check as a real calendar day, never in the future, or leaves it null', () => {
    expect(provenanceProblems(valid({ lastVerified: '16/10/2026' })).join()).toContain('neither null nor a YYYY-MM-DD date')
    expect(provenanceProblems(valid({ lastVerified: '2026-02-30' })).join()).toContain('neither null nor a YYYY-MM-DD date')
    expect(provenanceProblems(valid({ lastVerified: '2026-10-20' }), { today: '2026-10-16' }).join()).toContain('is in the future')
    // Written in Israel in the evening, read in UTC: the next day is allowed.
    expect(provenanceProblems(valid({ lastVerified: '2026-10-17' }), { today: '2026-10-16' })).toEqual([])
  })

  it('names a recorded author and the standing approval word for word', () => {
    expect(KNOWN_APPROVALS).toEqual(['approved by Tomer Gal (CTO) — standing approval, 2026-10-16'])
    expect(provenanceProblems(valid({ author: 'Tomer Gal' })).join()).toContain('is not an author id')
    expect(provenanceProblems(valid({ author: 'ai' })).join()).toContain('is not an author id')
    expect(provenanceProblems(valid({ approvedBy: 'reviewed and fact-checked by Tomer Gal' })).join())
      .toContain('is not a recorded approval')
  })
})

describe('the capability ids a record may cite', () => {
  it('resolves manifest entries first, with the plan gates their /features row adds', () => {
    const index = fixtureIndex()
    expect(index.get('webhook')).toMatchObject({ kind: 'manifest', gates: [] })
    expect(index.get('custom-domain')!.gates).toEqual([{ limit: 'custom_domains' }, { deployment: 'custom_domains' }])
    expect(index.get('repeatable-group')!.gates).toEqual([{ feature: 'repeatable_groups' }, { deployment: 'repeatable_groups' }])
  })

  it('knows a directory row under another id as an alias, and code-backed capabilities apart from the manifest', () => {
    const index = fixtureIndex()
    expect(index.get('bot-protection')).toMatchObject({ kind: 'alias', canonical: 'captcha' })
    expect(index.get('file-upload')).toMatchObject({ kind: 'directory', gates: [{ feature: 'file_upload' }] })
    expect(index.get('payment-field')).toMatchObject({ kind: 'code', gates: [{ deployment: 'payments' }] })
    expect(index.has('nothing-records-this')).toBe(false)
  })

  it('counts a directory row whose manifest entry was removed as missing from the manifest, not as an alias', () => {
    expect(fixtureIndex().get('removed-entry')).toMatchObject({ kind: 'directory', missingManifestEntry: 'removed-entry' })
  })

  it('points out a code entry the manifest or the directory now records', () => {
    expect(redundantCodeCapabilities({
      manifest: [{ id: 'webhook' }],
      directoryRows: [{ id: 'file-upload' }],
      codeCapabilities: [{ id: 'webhook' }, { id: 'file-upload' }, { id: 'payment-field' }],
    })).toEqual(['webhook', 'file-upload'])
  })
})

describe('assessing one page', () => {
  const index = fixtureIndex()
  const on = (name: string) => name !== 'custom_domains' && name !== 'payments'
  const assess = (record: Record<string, unknown> | null, today = '2026-10-16') =>
    assessPage({ url: '/features/x', family: 'features', record }, index, { isEnabled: on, today })

  it('lists capabilities production has switched off, and those behind a switch that is on', () => {
    const result = assess(valid({ capabilities: ['custom-domain', 'payment-field', 'repeatable-group', 'webhook'] }))
    expect(result.offInProduction).toEqual([
      { id: 'custom-domain', switch: 'custom_domains' },
      { id: 'payment-field', switch: 'payments' },
    ])
    expect(result.behindSwitch).toEqual([{ id: 'repeatable-group', switch: 'repeatable_groups' }])
  })

  it('separates unknown ids, aliases and capabilities the manifest does not record', () => {
    const result = assess(valid({ capabilities: ['webhok', 'bot-protection', 'file-upload', 'payment-field'] }))
    expect(result.unknown).toEqual(['webhok'])
    expect(result.aliases).toEqual([{ id: 'bot-protection', canonical: 'captcha' }])
    expect(result.notInManifest).toEqual([{ id: 'file-upload', kind: 'directory' }, { id: 'payment-field', kind: 'code' }])
  })

  it(`calls a check stale only after ${STALE_AFTER_DAYS} days, and a page nobody checked unverified`, () => {
    expect(assess(valid({ lastVerified: '2026-04-19' }), '2026-10-16')).toMatchObject({ ageDays: 180, stale: false })
    expect(assess(valid({ lastVerified: '2026-04-18' }), '2026-10-16')).toMatchObject({ ageDays: 181, stale: true })
    expect(assess(valid({ lastVerified: null }))).toMatchObject({ unverified: true, stale: false, ageDays: null })
    expect(assess(null).problems).toEqual(['no provenance record'])
  })

  it('tells where a brief and its record disagree', () => {
    expect(briefDisagreements(valid(), { capabilities: ['webhook'], lastVerified: '2026-10-16' })).toEqual([])
    expect(briefDisagreements(valid(), { capabilities: ['webhook', 'make'], lastVerified: null })).toEqual([
      'lastVerified: brief null, record 2026-10-16',
      'capabilities only in the brief: make',
    ])
  })
})

describe('the drift report', () => {
  const pages = [
    { url: '/features/a', family: 'features', origin: 'static-map', record: valid({ capabilities: ['custom-domain', 'webhook'] }) },
    { url: '/blog/b', family: 'blog', origin: 'catalog', record: valid({ capabilities: ['webhok'], lastVerified: null }) },
    { url: '/blog/c', family: 'blog', origin: 'catalog', record: valid({ lastVerified: '2025-01-01' }) },
    { url: '/tools/d', family: 'tools', origin: 'static-map', record: null },
    { url: '/features', family: 'features', origin: 'capability-directory', record: valid({ capabilities: ['webhook', 'captcha'] }) },
    { url: '/privacy-policy', family: 'exempt', origin: 'exempt', exempt: 'legal document', record: null },
  ]
  const report = buildDriftReport({
    pages,
    index: fixtureIndex(),
    manifestIds: ['webhook', 'custom-domain', 'captcha'],
    isEnabled: (name: string) => name !== 'custom_domains',
    briefs: new Map([['/features/a', { capabilities: ['custom-domain'], lastVerified: '2026-10-16', path: 'docs/seo/briefs/features/a.md' }]]),
    livePaths: ['/features/a', '/help/new-family'],
    today: '2026-10-16',
    staleAfterDays: STALE_AFTER_DAYS,
    assessPage,
    briefDisagreements,
  })

  it('groups every kind of drift', () => {
    expect(report.totals).toMatchObject({ urls: 6, covered: 5, exempt: 1, withRecord: 4 })
    expect(report.offInProduction.map((group) => [group.id, group.pages])).toEqual([['custom-domain', ['/features/a']]])
    expect(report.unknown).toEqual([{ url: '/blog/b', ids: ['webhok'] }])
    expect(report.stale.map((page) => page.url)).toEqual(['/blog/c'])
    expect(report.unverified.map((page) => page.url)).toEqual(['/blog/b'])
    expect(report.malformed).toEqual([{ url: '/tools/d', problems: ['no provenance record'] }])
    expect(report.briefMismatches).toEqual([{ url: '/features/a', brief: 'docs/seo/briefs/features/a.md', issues: ['capabilities only in the record: webhook'] }])
    expect(report.unmodeled).toEqual(['/help/new-family'])
  })

  it('does not count /features, which lists everything, as a page of a capability’s own', () => {
    expect(report.uncited).toEqual(['captcha'])
  })

  it('renders every section, exempt pages included', () => {
    const markdown = renderMarkdown(report, {
      generatedAt: '2026-10-16T00:00:00Z',
      today: '2026-10-16',
      staleAfterDays: STALE_AFTER_DAYS,
      flags: { source: 'test', error: null, version: 'abc' },
      sitemap: { compared: true, urls: 2, error: null },
    })
    for (const heading of [1, 2, 3, 4, 5, 6, 7, 8, 9]) expect(markdown).toMatch(new RegExp(`^## ${heading}\\. `, 'm'))
    expect(markdown).toContain('`/help/new-family`: in the live sitemap')
    expect(markdown).toContain('`/privacy-policy`: legal document')
  })

  it('never fails: it runs offline on this repository and resolves to exit code 0', async () => {
    const written: string[] = []
    const { exitCode, output } = await main(['--offline', '--json'], { stdout: { write: (text: string) => written.push(text) } })
    expect(exitCode).toBe(0)
    const json = JSON.parse(output)
    expect(json.error).toBeUndefined()
    expect(Array.isArray(json.pages)).toBe(true)
    expect(written.join('')).toBe(output)
  })

  it('reports its own errors instead of failing on them', async () => {
    const { exitCode, output } = await main(['--offline', '--flags-file', '/nonexistent/flags.json'], { stdout: { write: () => true } })
    expect(exitCode).toBe(0)
    expect(output).toContain('live flags unavailable: could not read /nonexistent/flags.json')
  })
})

describe('where the records live', () => {
  it('reads /features from the directory it renders: every row, by manifest id or by its own', () => {
    const record = capabilityDirectoryProvenance([
      { id: 'webhook', manifest: 'webhook' },
      { id: 'bot-protection', manifest: 'captcha' },
      { id: 'file-upload', manifest: null },
      { id: 'webhook-again', manifest: 'webhook' },
    ])
    expect(record.capabilities).toEqual(['webhook', 'captcha', 'file-upload'])
    expect(record.author).toBe(TOMER_GAL.id)
    expect(record.approvedBy).toBe(APPROVAL)
    expect(provenanceProblems(record, { today: record.lastVerified })).toEqual([])
  })

  it('reads a page brief’s front matter, and skips batch briefs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'provenance-briefs-'))
    try {
      mkdirSync(join(dir, 'features'))
      writeFileSync(join(dir, 'features', 'example.md'), [
        '---',
        'url: /features/example',
        'capabilities: [webhook, make]            # a comment',
        'lastVerified: 2026-10-16',
        '---',
        '# Brief',
      ].join('\n'))
      writeFileSync(join(dir, 'features', 'unchecked.md'), '---\nurl: /features/unchecked\ncapabilities: []\nlastVerified: null\n---\n')
      writeFileSync(join(dir, 'features', '_batch-2026-10-16-x.md'), '---\nurl: /features/batch\n---\n')
      const briefs = readBriefFrontMatter(dir)
      expect(briefs.get('/features/example')).toMatchObject({ capabilities: ['webhook', 'make'], lastVerified: '2026-10-16' })
      expect(briefs.get('/features/unchecked')).toMatchObject({ capabilities: [], lastVerified: null })
      expect(briefs.has('/features/batch')).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('a template page cites what its own form uses', () => {
  it('reads blocks and logic from a typed definition', () => {
    expect(templateCapabilities({
      properties: [
        { type: 'text', hidden: true },
        { type: 'signature' },
        { type: 'files' },
        { type: 'select', option_scores_enabled: true },
        { type: 'computed' },
        { type: 'nf-page-break' },
        { type: 'payment' },
        { type: 'repeater' },
        { type: 'text', logic: { conditions: { operatorIdentifier: 'and', children: [{ identifier: 'a' }] }, actions: ['show-block'] } },
        { type: 'text', logic: { conditions: { operatorIdentifier: 'and', children: [] }, actions: ['show-block'] } },
      ],
    })).toEqual([
      'hidden-fields-and-ids', 'signature-field', 'file-upload', 'option-scores', 'calculated-fields',
      'form-styles-and-pages', 'payment-field', 'repeatable-group', 'conditional-logic',
    ])
  })

  it('reads what the form’s own settings switch on', () => {
    const settings = {
      use_captcha: true,
      pdf_settings: { enabled: true },
      enable_partial_submissions: true,
      editable_submissions: true,
      max_submissions_count: 40,
      redirect_url: 'https://example.com/thanks',
      presentation_style: 'focused',
    }
    expect(templateSettingCapabilities(settings)).toEqual([
      'bot-protection', 'response-pdf', 'partial-submissions', 'editable-submissions', 'close-form', 'endings', 'form-styles-and-pages',
    ])
    expect(templateSettingCapabilities({ use_captcha: false, max_submissions_count: null, redirect_url: null, presentation_style: 'classic' })).toEqual([])
    expect(templateCapabilities({ ...settings, properties: [{ type: 'text' }] })).toContain('bot-protection')
  })

  it('counts a question its own condition reveals as conditional logic, not as a hidden field', () => {
    const revealed = { type: 'text', hidden: true, logic: { conditions: { operatorIdentifier: 'and', children: [{ identifier: 'a' }] }, actions: ['show-block'] } }
    expect(templateCapabilities({ properties: [revealed] })).toEqual(['conditional-logic'])
    expect(templateCapabilities({ properties: [{ ...revealed, logic: { ...revealed.logic, actions: ['require-answer'] } }] }))
      .toEqual(['conditional-logic', 'hidden-fields-and-ids'])
    expect(templateCapabilities({ properties: [{ type: 'text', hidden: true, generates_uuid: true, logic: revealed.logic }] }))
      .toEqual(['conditional-logic', 'hidden-fields-and-ids'])
  })

  it('derives nothing from a Hebrew overlay that holds no block types', () => {
    expect(templateCapabilities({ properties: [{ name: 'שם' }, { help: 'עזרה' }] })).toBeNull()
    expect(templateCapabilities(undefined)).toBeNull()
  })
})

describe('provenance never re-dates a page', () => {
  // The sitemap dates a catalog URL by the commit where its entry's text last
  // changed (scripts/generate-sitemap-lastmod.mjs). Recording a check is not
  // a change to the page, so the parsers leave the record out.
  const catalog = (provenance: string | null) => [
    'export const posts = [',
    '  {',
    "    slug: 'one',",
    provenance,
    "    title: 'אחת',",
    '  },',
    '  {',
    "    slug: 'two',",
    "    title: 'שתיים',",
    '  },',
    ']',
    '',
  ].filter((line) => line !== null).join('\n')

  it('dates catalog entries by their text without the record', () => {
    const before = ENTRY_PARSERS.slugArray(catalog(null))
    const oneLine = "    provenance: { capabilities: ['webhook'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },"
    const rechecked = oneLine.replace('lastVerified: null', "lastVerified: '2026-10-16'")
    expect(ENTRY_PARSERS.slugArray(catalog(oneLine))).toEqual(before)
    expect(ENTRY_PARSERS.slugArray(catalog(rechecked))).toEqual(before)
  })

  it('leaves out a keyed catalog entry’s record too', () => {
    const source = "export default {\n  'a': {\n    provenance: { capabilities: [] },\n    name: 'A',\n  },\n}\n"
    expect(ENTRY_PARSERS.keyedCatalog(source)).toEqual(ENTRY_PARSERS.keyedCatalog(source.replace('    provenance: { capabilities: [] },\n', '')))
  })

  it('does not ask for a post to be approved again when only its record changes', () => {
    const post = { slug: 'fixture', title: 'כותרת', author: TOMER_GAL.id }
    const inputs = { 'pages/blog/[slug].vue': 'renderer' }
    const recorded = { ...post, provenance: valid({ lastVerified: null }) }
    const rechecked = { ...post, provenance: valid({ lastVerified: '2026-10-16' }) }
    expect(blogReviewRevision(recorded, inputs)).toBe(blogReviewRevision(post, inputs))
    expect(blogReviewRevision(rechecked, inputs)).toBe(blogReviewRevision(post, inputs))
    expect(blogReviewRevision([recorded], inputs)).toBe(blogReviewRevision([post], inputs))
    expect(blogReviewRevision({ ...rechecked, title: 'אחרת' }, inputs)).not.toBe(blogReviewRevision(post, inputs))
  })

  it('leaves out a record written over several lines, comments included, and nothing else', () => {
    const entry = [
      "    slug: 'a',",
      '    provenance: {',
      "      // re-checked } after the audit, don't drop",
      "      capabilities: ['webhook'],",
      "      lastVerified: '2026-10-16',",
      '    },',
      "    title: 'כותרת { עם סוגריים }',",
      '',
    ].join('\n')
    expect(withoutProvenance(entry)).toBe("    slug: 'a',\n    title: 'כותרת { עם סוגריים }',\n")
    expect(withoutProvenance("    title: 'provenance: { not a key }',\n")).toBe("    title: 'provenance: { not a key }',\n")
  })

  it('keeps a provenance key that belongs to the page’s content, deeper than the entry', () => {
    const entry = [
      "    slug: 'a',",
      "    sections: [{ provenance: { source: 'kept' } }],",
      '    nested: {',
      '      provenance: { kept: true },',
      '    },',
      '',
    ].join('\n')
    expect(withoutProvenance(entry)).toBe(entry)
  })
})
