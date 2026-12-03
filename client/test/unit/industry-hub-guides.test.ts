import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import templateIndustries from '../../data/forms/templates/industries.json'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { INDUSTRY_HUBS_CHECKED_ON, INDUSTRY_HUB_PROVENANCE, industryHubPath } from '../../data/seo/industry-hub-provenance.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { INDEXABLE_STATIC_MARKETING_PATHS, PUBLISHED_INTEGRATION_SLUGS, isNoindexedTemplateSlug, isPrunedTemplateIndustrySlug, pathIsInSitemapExclude } from '../../lib/seo/indexability-contract.js'
import {
  INDUSTRY_HUB_GUIDE_SLUGS,
  guideOfficialLinks,
  guideTemplateRefs,
  hasIndustryHubGuide,
  loadIndustryHubGuide,
  loadIndustryHubGuideSource,
  resolveGuideCapability,
} from '../../lib/templates/industry-hub-guide.js'
import { resolveAvailability, resolveDetails, resolveOwner } from '../../lib/seo/capability-directory.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { getHelpArticle } from '../../data/help/catalog.js'
import { guides } from '../../data/guides/catalog.js'
import { localTemplatePage } from '../../lib/templates/template-capability-index.js'
import { templateChipIds, templateQuestionCount } from '../../lib/templates/template-capability-chips.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

/**
 * The use-case guides of the upgraded industry hubs (SEO + GEO plan item #27,
 * data/seo/industry-hubs/<slug>.js). Their claims were checked against
 * production and official sources on the date in their provenance record (the
 * ledger is docs/seo/briefs/templates/_batch-2026-10-17-industry-hubs.md);
 * these tests hold what can drift on its own: the templates a guide names
 * still exist and are published, every capability row and help article it
 * resolves still exists, its provenance names every capability its templates'
 * forms use, its links lead to live pages, and its legal citations point at an
 * official publisher.
 */

const files = readTemplateContentFiles()
const CHECKED_HUBS = ['construction_forms', 'automotive_forms', 'retail_forms', 'summer_camps_forms', 'real_estate_forms', 'childcare_forms', 'manufacturing_forms']
// The Ministry of Education publishes its standing directives (חוזרי מנכ"ל) and procedures on its own hosts.
const OFFICIAL_HOSTS = ['fs.knesset.gov.il', 'main.knesset.gov.il', 'www.nevo.co.il', 'www.gov.il', 'www.btl.gov.il', 'apps.education.gov.il', 'meyda.education.gov.il']
const livePath = (path) => INDEXABLE_STATIC_MARKETING_PATHS.includes(path)
  || blogPosts.some((post) => `/blog/${post.slug}` === path)
  || solutionPages.some((page) => `/solutions/${page.slug}` === path)
  || (path.startsWith('/templates/') && !pathIsInSitemapExclude(path))
  || path.startsWith('/help/')
  || guides.some((guide) => `/guides/${guide.slug}` === path)
  || PUBLISHED_INTEGRATION_SLUGS.some((slug) => `/integrations/${slug}` === path)
// A noindexed template is still a live page a guide may name (Tomer's decision
// of 26 Nov 2026: linking to a noindexed page is fine); a redirected or retired
// one is not.
const liveTemplate = (slug) => !pathIsInSitemapExclude(`/templates/${slug}`) || isNoindexedTemplateSlug(slug)
// The sweep of 26 Nov 2026 retired field-trip-permission-slip-form-template
// with a 301, and the summer camps guide's trip step went with it, so that
// guide names 4 templates in 4 steps. The other guides keep the floor of 5.
const MIN_GUIDE_TEMPLATES = { summer_camps_forms: 4 }
const MIN_GUIDE_STEPS = { summer_camps_forms: 4 }

describe('industry hub guides', () => {
  it('upgrades exactly the hubs whose claims were checked, none of them pruned', () => {
    expect([...INDUSTRY_HUB_GUIDE_SLUGS].sort()).toEqual([...CHECKED_HUBS].sort())
    for (const slug of INDUSTRY_HUB_GUIDE_SLUGS) {
      expect(Object.hasOwn(templateIndustries, slug), slug).toBe(true)
      expect(isPrunedTemplateIndustrySlug(slug), slug).toBe(false)
      expect(hasIndustryHubGuide(slug)).toBe(true)
    }
    expect(hasIndustryHubGuide('business_forms')).toBe(false)
  })

  it.each(CHECKED_HUBS)('%s has a provenance record checked under the standing approval', (slug) => {
    const record = INDUSTRY_HUB_PROVENANCE[industryHubPath(slug)]
    expect(record).toBeTruthy()
    // The ledger's check day, or a later day a hub was written or re-checked on; never one still to come
    // (a day of slack, since a day in Israel starts before the UTC day does).
    expect(record.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(record.lastVerified >= INDUSTRY_HUBS_CHECKED_ON, record.lastVerified).toBe(true)
    expect(record.lastVerified <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), record.lastVerified).toBe(true)
    expect(record.author).toBe('tomer-gal')
    expect(record.approvedBy).toBe(STANDING_APPROVAL.approval)
    expect(record.capabilities[0]).toBe('templates')
  })

  it.each(CHECKED_HUBS)('%s names only published templates, each with its own form or an API one', async (slug) => {
    const guide = await loadIndustryHubGuideSource(slug)
    const refs = guideTemplateRefs(guide)
    expect(refs.length).toBeGreaterThanOrEqual(MIN_GUIDE_TEMPLATES[slug] ?? 5)
    for (const ref of refs) {
      expect(files.has(ref.slug), ref.slug).toBe(true)
      expect(liveTemplate(ref.slug), ref.slug).toBe(true)
      expect(ref.label.trim(), ref.slug).not.toBe('')
    }
  })

  it.each(CHECKED_HUBS)('%s records every capability its templates’ forms use, and every row it resolves', async (slug) => {
    const guide = await loadIndustryHubGuideSource(slug)
    const record = INDUSTRY_HUB_PROVENANCE[industryHubPath(slug)]
    const derived = new Set()
    for (const ref of guideTemplateRefs(guide)) {
      const page = localTemplatePage(ref.slug, files.get(ref.slug))
      for (const id of templateChipIds(page?.structure)) derived.add(id)
    }
    for (const item of guide.capabilities.items) {
      const row = CAPABILITY_ROWS.find((candidate) => candidate.id === item.row)
      expect(row, item.row).toBeTruthy()
      derived.add(row.manifest || row.id)
    }
    expect([...derived].filter((id) => !record.capabilities.includes(id))).toEqual([])
  })

  it.each(CHECKED_HUBS)('%s resolves into a page: steps, plans, help articles and a FAQ', async (slug) => {
    const guide = await loadIndustryHubGuide(slug)
    expect(guide.lead.length).toBeGreaterThan(120)
    expect(guide.lead.length).toBeLessThan(700)
    expect(guide.updatedLabel).toMatch(/2026/)
    expect(guide.lastVerified).toBe(INDUSTRY_HUB_PROVENANCE[industryHubPath(slug)].lastVerified)
    expect(guide.workflow.steps.length).toBeGreaterThanOrEqual(MIN_GUIDE_STEPS[slug] ?? 5)
    for (const step of guide.workflow.steps) {
      expect(step.templates.length, step.title).toBeGreaterThan(0)
      for (const item of step.templates) {
        if (item.video) expect(item.video.href).toBe(`/templates/${item.slug}#template-video`)
      }
    }
    expect(guide.capabilities.rows.length).toBe((await loadIndustryHubGuideSource(slug)).capabilities.items.length)
    for (const row of guide.capabilities.rows) {
      expect(row.availability, row.id).toBeTruthy()
      if (row.owner) expect(livePath(row.owner.path) || row.owner.path.startsWith('/videos/'), row.owner.path).toBe(true)
      if (row.help) expect(row.help.title, row.id).toBeTruthy()
    }
    // A capability production has switched off never shows as built in.
    expect(guide.builtWith.groups.map((group) => group.id)).not.toContain('payment-field')
    expect(guide.limits.items.length).toBeGreaterThanOrEqual(5)
    expect(guide.faqs.length).toBeGreaterThanOrEqual(6)
    for (const link of guide.related) expect(livePath(link.to), link.to).toBe(true)
  })

  it('drops one row, never the whole guide, when production switches a capability off', async () => {
    const flags = { integrations: { google_drive: false }, messaging: { sms: false } }
    for (const slug of CHECKED_HUBS) {
      const guide = await loadIndustryHubGuide(slug, { flags })
      expect(guide, slug).not.toBeNull()
      expect(guide.capabilities.rows.map((row) => row.id), slug).not.toContain('google-drive')
      expect(guide.capabilities.rows.map((row) => row.id), slug).not.toContain('sms-notifications')
      expect(guide.faqs.length, slug).toBeGreaterThan(0)
    }
  })

  it('fails the build on a plan detail the directory row does not define', () => {
    const context = { rows: CAPABILITY_ROWS, resolveAvailability, resolveDetails, resolveOwner, getHelpArticle }
    expect(() => resolveGuideCapability({ row: 'google-drive', use: 'x', details: ['drive_folder_routng'] }, context)).toThrow(/defines no plan detail/)
    expect(() => resolveGuideCapability({ row: 'no-such-row', use: 'x' }, context)).toThrow(/unknown capability row/)
    expect(() => resolveGuideCapability({ row: 'webhook', use: 'x', help: '/help/no-such-article' }, context)).toThrow(/unknown help article/)
  })

  it('shows the hubs’ template videos with the players they link to', async () => {
    const automotive = await loadIndustryHubGuide('automotive_forms')
    expect(automotive.videos.map((video) => video.slug)).toEqual(expect.arrayContaining([
      'car-sale-agreement-form-template',
      'vehicle-handover-form-template',
      'vehicle-damage-report-form-template',
    ]))
    for (const video of automotive.videos) {
      expect(video.href).toBe(`/templates/${video.slug}#template-video`)
      expect(video.poster.jpg).toMatch(/\.jpg$/)
    }
  })

  it('reads the built-in capabilities from the forms, not from the guide', async () => {
    const construction = await loadIndustryHubGuide('construction_forms')
    const byId = Object.fromEntries(construction.builtWith.groups.map((group) => [group.id, group]))
    expect(byId['signature-field'].templates.map((item) => item.slug)).toContain('work-completion-confirmation-form-template')
    expect(byId['calculated-fields'].templates.map((item) => item.slug)).toEqual(['purchase-order-form-template'])
    expect(byId['file-upload'].gate).toBe('לייט ומעלה')
    // The inventory check-in's scanner field is defined only by the API, so the
    // table cannot see it (and says so).
    expect(byId['barcode-scanner']).toBeUndefined()
    expect(readFileSync(new URL('../../data/seo/industry-hubs/construction_forms.js', import.meta.url), 'utf8')).toContain('סריקת ברקוד')
  })

  it.each(CHECKED_HUBS)('%s cites only official publishers for Israeli rules', async (slug) => {
    const guide = await loadIndustryHubGuideSource(slug)
    for (const source of [...(guide.israel?.introSources || []), ...(guide.israel?.items || []).map((item) => item.source)]) {
      expect(OFFICIAL_HOSTS, source.url).toContain(new URL(source.url).host)
      expect(source.accessed).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      // A document dated only by its month (a procedure dated 'יולי 2023') keeps that precision.
      expect(source.published).toMatch(/^\d{4}-\d{2}(?:-\d{2})?$/)
    }
    // A step or a limit links out only to an official page: the service that
    // does what Formy doesn't, or the law a limit summarises.
    for (const href of guideOfficialLinks(guide)) {
      expect(OFFICIAL_HOSTS, href).toContain(new URL(href).host)
    }
  })

  it.each(CHECKED_HUBS)('%s promises nothing production has switched off', async (slug) => {
    const text = JSON.stringify(await loadIndustryHubGuideSource(slug))
    // Zapier's app and customer WhatsApp are off, and a Formy signature is not a certified one.
    expect(text).not.toMatch(/Zapier|WhatsApp|וואטסאפ|ווטסאפ/)
    expect(text).not.toMatch(/(?<!לא )חתימה אלקטרונית מאושרת/)
    // Payments are off: a guide that mentions payment in the form says it is not there.
    for (const sentence of text.split(/(?<=[.:])\s/).filter((part) => /תשלום בתוך הטופס|תשלום בטופס/.test(part))) {
      expect(sentence, sentence).toMatch(/אין|לא|כבוי/)
    }
  })

  it.each(CHECKED_HUBS)('%s types a Free plan quota only as the plan matrix has it', async (slug) => {
    // A static file that types a quota is pinned to api/config/plans.php by a
    // test (docs/seo/entity-facts.md); the plan matrix is pinned there.
    const text = JSON.stringify(await loadIndustryHubGuideSource(slug))
    const free = FALLBACK_PLAN_MATRIX.tiers.free.limits
    const typed: [RegExp, number][] = [
      [/מוגבל ל-(\d+) שאלות|פחות מ-(\d+) שאלות/g, free.fields_per_form],
      [/עד (\d+) מסמכים|במכסה של (\d+) מסמכים/g, free.signed_submissions_limit],
      [/עד (\d+) שלבים/g, free.max_signing_steps],
    ]
    for (const [pattern, value] of typed) {
      for (const match of text.matchAll(pattern)) expect(Number(match[1] ?? match[2]), `${slug}: ${match[0]}`).toBe(value)
    }
  })

  it('counts the questions of the two manufacturing forms the Free plan cuts, from the forms', async () => {
    const text = JSON.stringify(await loadIndustryHubGuideSource('manufacturing_forms'))
    const count = (slug: string) => templateQuestionCount(localTemplatePage(slug, files.get(slug))?.structure)
    const inspection = count('incoming-quality-inspection-form-template')
    const calibration = count('instrument-calibration-log-form-template')
    const freeFields = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form
    expect(Math.min(inspection, calibration)).toBeGreaterThan(freeFields)
    expect(text).toContain(`ביקורת הקבלה (${inspection} שאלות) ורישום הכיול (${calibration})`)
  })
})
