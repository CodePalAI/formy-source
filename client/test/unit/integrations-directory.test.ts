import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import he from '~/i18n/lang/he.json'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import integrationMetaHe from '~/data/integrations/meta.he.js'
import * as directoryData from '~/data/integrations/directory.js'
import {
  CONNECTION_KINDS,
  INTEGRATION_ENTRIES,
  INTEGRATION_SCREENSHOTS,
  INTEGRATION_SCREENSHOTS_CAPTURED_AT,
  INTEGRATION_GROUPS,
  INTEGRATION_LIMIT_IDS,
  INTEGRATION_SETUP_STEPS,
  INTEGRATION_TASKS,
  INTEGRATION_UI_LABELS,
  INTEGRATIONS_DIRECTORY_AUTHOR,
  INTEGRATIONS_DIRECTORY_CAPABILITIES,
  INTEGRATIONS_DIRECTORY_VERIFIED_AT,
  INTEGRATIONS_PLANNED_PATHS,
  MCP_SERVER_URL,
} from '~/data/integrations/directory.js'
import { AI_ASSISTANTS_PATH, MCP_SERVER_URL as AI_PAGE_MCP_SERVER_URL } from '~/data/seo/ai-assistants.js'
import { CAPABILITY_LIMITS, CAPABILITY_ROWS, PLANNED_OWNER_PATHS } from '~/data/seo/capability-directory.js'
import { CODE_CAPABILITIES, STATIC_PAGE_PROVENANCE } from '~/data/seo/page-provenance.js'
import { capabilities } from '~/data/capabilities.js'
import { STANDING_APPROVAL } from '~/data/editorial/standing-approval.js'
import { normalizeSignupRef } from '~/lib/auth/signup-ref.js'
import { stripBidiMarks } from '~/lib/bidi.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { INTEGRATION_CATALOG } from '~/lib/integrations/catalog.js'
import * as directoryLib from '~/lib/integrations/directory.js'
import {
  buildIntegrationsFaq,
  buildIntegrationsItemList,
  integrationsByPlan,
  integrationsDirectoryLinks,
  integrationsMetaDescription,
  joinHebrew,
  publishedGuide,
  resolveIntegrationLimits,
  resolveIntegrationsDirectory,
  resolveTasks,
} from '~/lib/integrations/directory.js'
import * as capabilityLib from '~/lib/seo/capability-directory.js'
import { isLiveOwnerPath, resolveRow } from '~/lib/seo/capability-directory.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '~/lib/seo/indexability-contract.js'
import { useMarketingCtaAuth } from '~/composables/useMarketingCtaAuth.js'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'
import { productionAuthorityGeneration } from '../support/authority-generation'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

/*
 * /integrations answers "what does Formy connect to, how, and on which plan".
 * Its plans are read from the /features capability rows against the live plan
 * matrix, its links are resolved, never typed, and its FAQ and structured data
 * are built from the same cards the reader sees. These tests hold all three,
 * and pin every product label the page quotes to the product.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const readRepo = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')

// Production on 2026-10-16 (https://formy.co.il/api/content/feature-flags),
// trimmed to the switches the directory reads. Read again on 2026-11-12
// (version f2fbfb6cf): the same values.
const LIVE_FLAGS = Object.freeze({
  integrations: { zapier: false, google_drive: true, morning: true, telegram: true },
  integrations_configured: { google_sheets: true, google_drive: true, telegram: true, sms: true, zapier: false },
  messaging: { sms: true, whatsapp: false },
  payments: { enabled: false },
  custom_domains: false,
  computed_fields: true,
  repeatable_groups: true,
  ai_features: true,
})
const live = { matrix: FALLBACK_PLAN_MATRIX, flags: LIVE_FLAGS }
const withFlags = (patch: Record<string, unknown>) => ({ matrix: FALLBACK_PLAN_MATRIX, flags: { ...LIVE_FLAGS, ...patch } })

const rowById = new Map(CAPABILITY_ROWS.map((row) => [row.id, row]))
const manifestIds = new Set(capabilities.map((capability) => capability.id))
const codeIds = new Set(CODE_CAPABILITIES.map((capability: { id: string }) => capability.id))
const plannedPaths = new Set([...PLANNED_OWNER_PATHS, ...INTEGRATIONS_PLANNED_PATHS])

const labelAt = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], he)
const jsonStrings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(jsonStrings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(jsonStrings)
  return []
}

describe('integrations directory data', () => {
  it('reads every card\'s plan from a /features capability row', () => {
    for (const entry of INTEGRATION_ENTRIES) {
      expect(rowById.has(entry.capability), `${entry.id}: no capability row "${entry.capability}"`).toBe(true)
      expect(INTEGRATION_GROUPS.some((group) => group.id === entry.group), entry.id).toBe(true)
      expect(CONNECTION_KINDS[entry.via as keyof typeof CONNECTION_KINDS], `${entry.id}: via ${entry.via}`).toBeTruthy()
    }
    const ids = INTEGRATION_ENTRIES.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const group of INTEGRATION_GROUPS) {
      expect(INTEGRATION_ENTRIES.some((entry) => entry.group === group.id), group.id).toBe(true)
    }
  })

  it('writes each card for a reader: what it does, how to connect it, and where it stops', () => {
    for (const entry of INTEGRATION_ENTRIES) {
      for (const field of ['name', 'short', 'does', 'connect'] as const) {
        expect(String(entry[field] || '').trim(), `${entry.id}.${field}`).not.toBe('')
      }
      expect(entry.does.length, `${entry.id}.does`).toBeLessThanOrEqual(220)
      expect(entry.connect.length, `${entry.id}.connect`).toBeLessThanOrEqual(220)
      expect(/[\u0590-\u05FF]/.test(entry.does), `${entry.id}.does is Hebrew`).toBe(true)
    }
  })

  it('records every capability its claims depend on for page provenance', () => {
    for (const entry of INTEGRATION_ENTRIES) {
      const row = rowById.get(entry.capability)!
      expect(INTEGRATIONS_DIRECTORY_CAPABILITIES, entry.id).toContain(row.manifest || row.id)
    }
    for (const id of INTEGRATIONS_DIRECTORY_CAPABILITIES) {
      const known = manifestIds.has(id) || rowById.has(id) || codeIds.has(id)
      expect(known, `${id} is neither a manifest id, a directory row nor a code capability`).toBe(true)
    }
    expect(STATIC_PAGE_PROVENANCE['/integrations']).toEqual({
      capabilities: [...INTEGRATIONS_DIRECTORY_CAPABILITIES],
      lastVerified: INTEGRATIONS_DIRECTORY_VERIFIED_AT,
      author: 'tomer-gal',
      approvedBy: STANDING_APPROVAL.approval,
    })
    expect(INTEGRATIONS_DIRECTORY_VERIFIED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(INTEGRATIONS_DIRECTORY_AUTHOR).toBe(TOMER_GAL)
  })

  it('quotes product labels exactly as the product shows them', () => {
    const copy = JSON.stringify(jsonStrings(Object.values(directoryData))) + read('lib/integrations/directory.js')
    for (const { label, key, file } of INTEGRATION_UI_LABELS) {
      if (key) {
        expect(labelAt(key), `${key} in he.json`).toBe(label)
      } else {
        const source = readRepo(file!)
        const haystack = file!.endsWith('.json') ? jsonStrings(JSON.parse(source)) : [source]
        expect(haystack.some((text) => text.includes(label)), `"${label}" in ${file}`).toBe(true)
      }
      expect(copy.includes(label), `"${label}" is listed but never quoted`).toBe(true)
    }
  })

  it('keeps the MCP facts it copies in step with the AI assistants page', () => {
    expect(MCP_SERVER_URL).toBe(AI_PAGE_MCP_SERVER_URL)
    expect(INTEGRATION_ENTRIES.find((entry) => entry.id === 'ai-assistants')!.buyer).toEqual([AI_ASSISTANTS_PATH])
  })

  it("says Morning connects by approval email, in the product's own words", () => {
    const morning = INTEGRATION_ENTRIES.find((entry) => entry.id === 'morning')!
    expect(morning.connect).toContain('מנהל סביבת עבודה מחבר חשבון מורנינג קיים')
    expect(morning.connect).toContain('מאשרים את המייל ממורנינג')
    expect(rowById.get(morning.capability)!.availability).toBeUndefined()
    expect(INTEGRATIONS_PLANNED_PATHS).not.toContain('/features/morning-integration')
    expect(morning.buyer).toContain('/features/morning-integration')
  })

  it('never says Morning connects by arrangement while no Morning account can be connected', () => {
    // A merge must not bring back "connected with Formy's help": Formy's
    // staff could not connect a customer's Morning account either (SEO #24).
    const sources = [
      'data/integrations/directory.js', 'lib/integrations/directory.js', 'lib/seo/capability-directory.js',
      'data/seo/capability-directory.js', 'data/seo/quote-acceptance.js', 'data/seo/solution-pages.js',
      'data/seo/comparison-pages.js', 'data/seo/blog-posts.js', 'data/seo/integration-faqs.js',
      'data/seo/ai-form-assistant.js', 'data/guides/bodies/quote-to-invoice.js', 'data/guides/catalog.js',
      'data/changelog/2026-10.js', 'data/templates/content/price-quote-form-template.json',
      'pages/features/form-templates.vue', 'pages/features/appointment-booking.vue', 'pages/features/payment-forms.vue',
      'components/pages/integrations/StripePaymentIntegrationBody.vue', 'i18n/lang/he.json', 'i18n/lang/en.json',
      'public/llms.txt',
    ]
    for (const file of sources) {
      const offenders = read(file).split('\n')
        .filter((line) => /Morning|מורנינג|חשבונית ירוקה/.test(line))
        .filter((line) => /בתיאום עם (?:צוות )?Formy|החיבור בתיאום|connected (?:by arrangement|with Formy)|Formy's (?:team|help)/.test(line))
      expect(offenders, file).toEqual([])
    }
  })

  it('names no Formy app on Zapier, Make or monday.com, and no payment or WhatsApp channel', () => {
    const text = JSON.stringify(jsonStrings([INTEGRATION_ENTRIES, INTEGRATION_GROUPS]))
    expect(text).not.toMatch(/אפליקציית Formy רשמית|אפליקציה של Formy (?:זמינה|קיימת)|Formy Zapier app/)
    for (const id of ['make', 'zapier', 'monday']) {
      expect(INTEGRATION_ENTRIES.find((entry) => entry.id === id)!.limit, id).toMatch(/אין אפליקציה של Formy/)
    }
    expect(INTEGRATION_ENTRIES.some((entry) => /stripe|תשלום|וואטסאפ|whatsapp/i.test(`${entry.name} ${entry.does}`))).toBe(false)
  })

  it('makes no instant-delivery promise', () => {
    const copy = JSON.stringify(jsonStrings(Object.values(directoryData))) + read('lib/integrations/directory.js')
    expect(copy).not.toMatch(/בזמן אמת|תוך שניות|מיידי|מיד עם/)
  })

  it('uses icons from Iconify collections installed with the app', () => {
    const pkg = JSON.parse(read('package.json'))
    const installed = { ...pkg.dependencies, ...pkg.devDependencies }
    for (const { id, icon } of INTEGRATION_ENTRIES) {
      const match = icon.match(/^i-([a-z0-9-]+):[a-z0-9-]+$/)
      expect(match, `${id}: "${icon}"`).toBeTruthy()
      expect(installed[`@iconify-json/${match![1]}`], `${id}: @iconify-json/${match![1]}`).toBeTruthy()
      const collection = JSON.parse(read(`node_modules/@iconify-json/${match![1]}/icons.json`))
      const name = icon.split(':')[1]
      expect(Boolean(collection.icons[name] || collection.aliases?.[name]), `${id}: ${icon} exists`).toBe(true)
    }
  })
})

describe('integrations directory links', () => {
  it('names only buyer pages that are live or planned', () => {
    for (const entry of INTEGRATION_ENTRIES) {
      for (const path of entry.buyer) {
        expect(isLiveOwnerPath(path) || plannedPaths.has(path), `${entry.id}: ${path}`).toBe(true)
      }
    }
  })

  it('links every page it renders to a route that resolves today, never to a redirect', () => {
    const links = integrationsDirectoryLinks(live)
    expect(links.length).toBeGreaterThan(15)
    for (const path of links) {
      if (path.startsWith('/videos/')) continue
      expect(linkResolves(path), path).toBe(true)
    }
    expect(links).not.toContain('/integrations/how-to-trigger-a-webhook-on-a-new-notion-form-submission')
    expect(links.some((path) => path.includes('?'))).toBe(false)
  })

  it('links every published setup guide, so none sits outside the hub', () => {
    const linked = new Set(integrationsDirectoryLinks(live))
    for (const slug of PUBLISHED_INTEGRATION_SLUGS) {
      expect(linked.has(`/integrations/${slug}`), slug).toBe(true)
    }
    const guides = [
      ...INTEGRATION_ENTRIES.map((entry) => entry.guide),
      ...INTEGRATION_LIMIT_IDS.map((limit) => limit.guide),
    ].filter(Boolean)
    for (const slug of guides) expect(PUBLISHED_INTEGRATION_SLUGS, slug!).toContain(slug)
    expect(INTEGRATION_CATALOG.map((entry) => entry.slug).sort()).toEqual([...PUBLISHED_INTEGRATION_SLUGS].sort())
  })

  it('links a guide only while it is published and listed', () => {
    const slug = 'how-to-connect-your-form-with-monday'
    expect(publishedGuide(slug)?.path).toBe(`/integrations/${slug}`)
    expect(publishedGuide(slug, { metaBySlug: { ...integrationMetaHe, [slug]: { ...integrationMetaHe[slug], unlisted: true } } })).toBeNull()
    expect(publishedGuide(slug, { published: [] })).toBeNull()
    expect(publishedGuide('not-a-guide')).toBeNull()
  })

  it('links a buyer page once it is live, and its fallback while it is not', () => {
    // The Drive buyer page went live with SEO #22 (2026-10-17); without it the
    // card falls back to the upload page, as it did while the page was planned.
    const drive = INTEGRATION_ENTRIES.find((entry) => entry.id === 'google-drive')!
    expect(capabilityLib.LIVE_STATIC_OWNER_PATHS).toContain('/features/google-drive-integration')
    expect(directoryLib.resolveEntry(drive, live).buyer?.path).toBe('/features/google-drive-integration')
    const withoutIt = new Set([...capabilityLib.LIVE_STATIC_OWNER_PATHS].filter((path) => path !== '/features/google-drive-integration'))
    expect(directoryLib.resolveEntry(drive, { ...live, live: withoutIt }).buyer?.path).toBe('/features/file-upload')
  })

  it('sends the automation group to the platform comparison', () => {
    const platform = resolveIntegrationsDirectory(live).groups.find((group) => group.id === 'platform')!
    expect(platform.explainer?.path).toBe('/blog/make-vs-zapier-vs-n8n')
  })
})

describe('integrations directory availability', () => {
  it('shows the plan /features shows for the same capability', () => {
    const { entries } = resolveIntegrationsDirectory(live)
    for (const entry of INTEGRATION_ENTRIES.filter((candidate) => !candidate.extraGates)) {
      const row = resolveRow(rowById.get(entry.capability)!, live)
      expect(entries.find((resolved) => resolved.id === entry.id)!.availability.label, entry.id).toBe(row.availability.label)
    }
  })

  it('reads the tiers production runs on 2026-11-12', () => {
    const { entries } = resolveIntegrationsDirectory(live)
    const tier = (id: string) => entries.find((entry) => entry.id === id)!.availability
    expect(tier('google-sheets').tier).toBe('free')
    expect(tier('webhook').tier).toBe('free')
    expect(tier('make').tier).toBe('free')
    expect(tier('ai-assistants').tier).toBe('free')
    expect(tier('email').tier).toBe('free')
    expect(tier('sms')).toMatchObject({ tier: 'lite', trialWithheld: true })
    expect(tier('google-drive').tier).toBe('lite')
    for (const id of ['slack', 'discord', 'telegram', 'tracking']) expect(tier(id).tier, id).toBe('basic')
    expect(tier('morning')).toMatchObject({ status: 'available', tier: 'basic' })
  })

  it('lists the plan details that open later than the card', () => {
    const { entries } = resolveIntegrationsDirectory(live)
    const details = (id: string) => entries.find((entry) => entry.id === id)!.details.map((detail: { text: string }) => detail.text)
    expect(details('google-sheets')).toContain('שורה נפרדת לכל פריט ברשימת פריטים: בייסיק ומעלה')
    expect(details('google-drive')).toContain('תת-תיקיות לפי תשובות: בייסיק ומעלה')
    expect(details('sms').join(' ')).toMatch(/הודעות SMS בחודש — לייט: 25 · בייסיק: 150 · פרו: 500/)
    expect(details('email').join(' ')).toContain('לייט ומעלה')
  })

  it('follows the switches: Telegram, SMS and Drive turn unavailable when production turns them off', () => {
    const off = resolveIntegrationsDirectory(withFlags({
      integrations_configured: { ...LIVE_FLAGS.integrations_configured, telegram: false },
      integrations: { ...LIVE_FLAGS.integrations, google_drive: false },
      messaging: { sms: false, whatsapp: false },
    }))
    const status = (id: string) => off.entries.find((entry) => entry.id === id)!.availability.status
    expect(status('telegram')).toBe('unavailable')
    expect(status('sms')).toBe('unavailable')
    expect(status('google-drive')).toBe('unavailable')
    expect(status('slack')).toBe('available')
    const native = off.groups.find((group) => group.id === 'native')!
    expect(native.summary).not.toMatch(/SMS|Telegram|Google Drive/)
    expect(native.summary).toContain('Google Sheets')
    expect(resolveIntegrationsDirectory(live).groups.find((group) => group.id === 'native')!.summary)
      .toBe('Google Sheets, Google Drive, מייל, SMS, Slack, Discord, Telegram, Webhook ו-Make.')
  })

  it('drops a "not available" item the day production ships it', () => {
    expect(resolveIntegrationLimits(live).map((limit) => limit.id)).toEqual(['no-payments', 'no-whatsapp-sending', 'no-zapier-app'])
    const shipped = resolveIntegrationLimits(withFlags({
      payments: { enabled: true },
      messaging: { sms: true, whatsapp: true },
      integrations: { ...LIVE_FLAGS.integrations, zapier: true },
      integrations_configured: { ...LIVE_FLAGS.integrations_configured, zapier: true },
    }))
    expect(shipped).toEqual([])
    for (const { id } of INTEGRATION_LIMIT_IDS) expect(CAPABILITY_LIMITS.some((limit) => limit.id === id), id).toBe(true)
  })

  it('puts every plan in its row of the per-plan table, and nothing switched off', () => {
    const plans = integrationsByPlan(resolveIntegrationsDirectory(live).entries, live)
    expect(plans.map((row) => row.tier)).toEqual(['free', 'lite', 'basic', 'pro'])
    expect(plans[0].items).toEqual(expect.arrayContaining(['Google Sheets', 'Webhook', 'Make', 'מייל']))
    expect(plans[1].items).toEqual(expect.arrayContaining(['Google Drive', 'SMS (לא בתקופת ניסיון)']))
    expect(plans[2].items).toEqual(expect.arrayContaining(['Slack', 'Discord', 'Telegram', 'מורנינג']))
    const off = integrationsByPlan(resolveIntegrationsDirectory(withFlags({ messaging: { sms: false, whatsapp: false } })).entries, live)
    expect(off.flatMap((row) => row.items).some((item) => item.startsWith('SMS'))).toBe(false)
  })

  it('answers each job with the card and the plan of the part it needs', () => {
    const tasks = resolveTasks(resolveIntegrationsDirectory(live).entries, live)
    expect(tasks.map((task) => task.id)).toEqual(INTEGRATION_TASKS.map((task) => task.id))
    const option = (task: string, id: string) => tasks.find((row) => row.id === task)!.options.find((entry) => entry.id === id)!
    expect(option('confirm', 'email').label).toBe('לייט ומעלה')
    expect(option('files', 'google-drive').label).toBe('בייסיק ומעלה')
    expect(option('invoice', 'morning').label).toBe('בייסיק ומעלה')
    expect(option('sheet', 'google-sheets').label).toBe('בכל המסלולים')
    // The API does not hand over responses; the webhook does.
    expect(tasks.find((row) => row.id === 'own-system')!.options.map((entry) => entry.id)).toEqual(['webhook'])
    expect(option('sign-from-system', 'api').label).toBe('בכל המסלולים')
    for (const task of tasks) for (const entry of task.options) expect(entry.anchor).toBe(`int-${entry.id}`)
  })

  it('reads a card as unavailable when production hides or unconfigures the editor card it goes through', () => {
    const hidden = resolveIntegrationsDirectory(withFlags({
      integrations: { ...LIVE_FLAGS.integrations, slack: false, webhook: false },
    }))
    const status = (id: string) => hidden.entries.find((entry) => entry.id === id)!.availability.status
    for (const id of ['slack', 'webhook', 'zapier', 'n8n-and-more']) expect(status(id), id).toBe('unavailable')
    for (const id of ['discord', 'make', 'monday', 'google-sheets']) expect(status(id), id).toBe('available')
    const unconfigured = resolveIntegrationsDirectory(withFlags({
      integrations_configured: { ...LIVE_FLAGS.integrations_configured, google_sheets: false },
    }))
    expect(unconfigured.entries.find((entry) => entry.id === 'google-sheets')!.availability.status).toBe('unavailable')
    // Make publishes no flag of its own, so its card follows its row.
    expect(directoryLib.productCardsOffered({ products: ['make'] }, LIVE_FLAGS)).toBe(true)
  })

  it('drops "no Formy app on Zapier" from the Zapier card the day one ships', () => {
    const zapier = (options: typeof live) => resolveIntegrationsDirectory(options).entries.find((entry) => entry.id === 'zapier')!
    expect(zapier(live).limit).toContain('אין אפליקציה של Formy ב-Zapier')
    expect(zapier(withFlags({ integrations: { ...LIVE_FLAGS.integrations, zapier: true } })).limit).toBe('')
  })

  it('mentions "what does not connect yet" only while something is listed there', () => {
    const directory = resolveIntegrationsDirectory(live)
    const limits = resolveIntegrationLimits(live)
    expect(directoryLib.integrationsHeroAnswer(directory, { limits })).toContain('מה עוד לא מתחבר')
    expect(integrationsMetaDescription(directory, { ...live, limits })).toContain('מה עדיין לא זמין')
    expect(directoryLib.integrationsHeroAnswer(directory, { limits: [] })).not.toContain('מה עוד לא')
    expect(integrationsMetaDescription(directory, { ...live, limits: [] })).not.toContain('מה עוד לא')
  })
})

describe('integrations directory FAQ and structured data', () => {
  const directory = resolveIntegrationsDirectory(live)

  it('answers from the cards, and leaves out what a switch makes moot', () => {
    const faq = buildIntegrationsFaq(directory, live)
    const questions = faq.map((item) => item.question)
    expect(questions).toContain('יש ל-Formy אפליקציה ב-Zapier או ב-Make?')
    expect(questions).toContain('אפשר לגבות תשלום בטופס או לשלוח הודעות וואטסאפ?')
    expect(faq.find((item) => item.question.startsWith('יש חיבור לחשבונית ירוקה'))!.answer)
      .toContain('באישור מייל מ-Morning')
    const assistants = faq.find((item) => item.question.startsWith('אפשר לחבר את Claude'))!.answer
    if (productionAuthorityGeneration() === 0) {
      expect(assistants).toContain('מיועד לקריאה')
      expect(assistants).toContain('בקשת ייצוא שלו מחכה לאישור שלכם ב-Formy')
    } else {
      // Since generation 1 the assistant also creates and edits drafts, never a published form.
      expect(assistants).not.toContain('מיועד לקריאה')
      expect(assistants).toContain('יוצר טיוטות של טפסים ועורך אותן')
      expect(assistants).toContain('טופס שכבר פורסם הוא לא עורך')
      expect(assistants).toContain('בקשת ייצוא שלו מחכים לאישור שלכם ב-Formy')
    }
    for (const item of faq) expect(item.answer.length, item.question).toBeLessThanOrEqual(700)

    const zapierShipped = withFlags({ integrations: { ...LIVE_FLAGS.integrations, zapier: true }, integrations_configured: { ...LIVE_FLAGS.integrations_configured, zapier: true } })
    expect(buildIntegrationsFaq(resolveIntegrationsDirectory(zapierShipped), zapierShipped).map((item) => item.question))
      .not.toContain('יש ל-Formy אפליקציה ב-Zapier או ב-Make?')
    const paymentsOn = withFlags({ payments: { enabled: true }, messaging: { sms: true, whatsapp: true } })
    expect(buildIntegrationsFaq(resolveIntegrationsDirectory(paymentsOn), paymentsOn).map((item) => item.question).join(' '))
      .not.toMatch(/תשלום|וואטסאפ/)
  })

  it('keeps the ItemList equal to the visible cards', () => {
    const list = buildIntegrationsItemList(directory.entries, { origin: 'https://formy.co.il', id: 'x#integrations', name: 'x' })
    expect(list.numberOfItems).toBe(directory.entries.length)
    expect(list.itemListElement.map((item: { name: string }) => item.name)).toEqual(directory.entries.map((entry) => entry.name))
    list.itemListElement.forEach((item: { url?: string, description: string }, index: number) => {
      const entry = directory.entries[index]
      expect(item.url).toBe(entry.url ? `https://formy.co.il${entry.url}` : undefined)
      expect(item.description).toContain(entry.does)
      expect(item.description).toContain(entry.availability.label)
      // A part with a plan of its own carries it, as on the card.
      for (const detail of entry.details) expect(item.description).toContain(detail.text)
    })
    const drive = list.itemListElement.find((item: { name: string }) => item.name === 'Google Drive')
    expect(drive.description).toContain('תת-תיקיות לפי תשובות: בייסיק ומעלה')
  })

  it('joins Hebrew lists with the right conjunction', () => {
    expect(joinHebrew(['Slack', 'SMS', 'Make'])).toBe('Slack, SMS ו-Make')
    expect(joinHebrew(['Webhook', 'מייל'])).toBe('Webhook ומייל')
    expect(joinHebrew(['Make'])).toBe('Make')
  })

  it('states the deciding plan facts in a meta description of at most 160 characters', () => {
    const description = integrationsMetaDescription(directory, { ...live, limits: resolveIntegrationLimits(live) })
    expect(description.length).toBeLessThanOrEqual(160)
    expect(description).toContain('Google Sheets ו-Webhook ו-Make בכל המסלולים')
    expect(description).toContain('SMS ו-Drive ממסלול לייט')
    expect(description).toContain('Slack ממסלול בייסיק')
  })
})

/** Width and height of a baseline or progressive JPEG, and whether it carries APP1 (Exif or XMP). */
function jpegInfo(bytes: Buffer) {
  expect(bytes.readUInt16BE(0)).toBe(0xFFD8)
  let offset = 2
  let app1 = false
  while (offset < bytes.length) {
    const marker = bytes.readUInt16BE(offset)
    const length = bytes.readUInt16BE(offset + 2)
    if (marker === 0xFFE1) app1 = true
    if (marker === 0xFFC0 || marker === 0xFFC2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7), app1 }
    }
    offset += 2 + length
  }
  throw new Error('No SOF marker')
}

/** Width and height of a WebP, and the names of its RIFF chunks. */
function webpInfo(bytes: Buffer) {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF')
  expect(bytes.toString('ascii', 8, 12)).toBe('WEBP')
  const chunks: string[] = []
  let size: { width: number, height: number } | null = null
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    const data = offset + 8
    chunks.push(name)
    if (name === 'VP8 ') {
      size = { width: bytes.readUInt16LE(data + 6) & 0x3FFF, height: bytes.readUInt16LE(data + 8) & 0x3FFF }
    } else if (name === 'VP8L') {
      const bits = bytes.readUInt32LE(data + 1)
      size = { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 }
    } else if (name === 'VP8X') {
      size = { width: bytes.readUIntLE(data + 4, 3) + 1, height: bytes.readUIntLE(data + 7, 3) + 1 }
    }
    offset = data + length + (length % 2)
  }
  return { ...size!, chunks }
}

describe('integrations directory: real screenshots', () => {
  const shots = Object.entries(INTEGRATION_SCREENSHOTS) as Array<[string, Record<string, any>]>

  it('ships each screenshot as WebP and JPEG, at the size it declares, without metadata', () => {
    expect(shots.map(([key]) => key)).toEqual(['tab', 'catalog', 'events'])
    // Captured on the first check and not retaken on the 2026-11-12 re-check,
    // which found the cards the catalogue offers unchanged.
    expect(INTEGRATION_SCREENSHOTS_CAPTURED_AT).toBe('2026-10-16')
    expect(INTEGRATION_SCREENSHOTS_CAPTURED_AT <= INTEGRATIONS_DIRECTORY_VERIFIED_AT).toBe(true)
    for (const [key, shot] of shots) {
      expect(shot.webp, key).toMatch(/^\/img\/product\/integrations?-[a-z-]+-he\.webp$/)
      expect(shot.jpg, key).toBe(shot.webp.replace(/\.webp$/, '.jpg'))
      const jpeg = jpegInfo(readFileSync(resolve(clientRoot, `public${shot.jpg}`)))
      const webp = webpInfo(readFileSync(resolve(clientRoot, `public${shot.webp}`)))
      expect({ width: jpeg.width, height: jpeg.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect({ width: webp.width, height: webp.height }, key).toEqual({ width: shot.width, height: shot.height })
      expect(jpeg.app1, `${key}: Exif or XMP left in the JPEG`).toBe(false)
      expect(webp.chunks.filter((chunk) => ['EXIF', 'XMP '].includes(chunk)), key).toEqual([])
      expect(shot.alt, key).toMatch(/[\u0590-\u05FF]/)
      expect(shot.alt.length, key).toBeGreaterThan(80)
      expect(shot.caption, key).toContain('נתונים בדויים')
    }
  })
})

// The real page script and template, with only Nuxt's runtime stubbed.
async function renderDirectoryPage({ authenticated = false, flags = LIVE_FLAGS } = {}) {
  const sfc = parse(read('pages/integrations/index.vue')).descriptor
  const metadata: Record<string, unknown>[] = []
  const heads: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  const dependencies = {
    computed: Vue.computed,
    ...directoryData,
    ...directoryLib,
    authorPagePath: capabilityLib.authorPagePath,
    AVAILABILITY_LABELS: capabilityLib.AVAILABILITY_LABELS,
    authorPersonJsonLd,
    useMarketingCtaAuth,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useCurrentActor: () => ({ isAuthenticated: Vue.ref(authenticated), isLocalActorMode: Vue.ref(false) }),
    useFeatureFlag: () => false,
    useState: () => Vue.ref(flags),
    usePlanMatrix: () => ({ matrix: Vue.ref(FALLBACK_PLAN_MATRIX) }),
    useOpnSeoMeta: (value: Record<string, unknown>) => metadata.push(value),
    useHead: (value: typeof heads[number]) => heads.push(value),
  }
  const body = sfc.scriptSetup!.content.replace(/^import [\s\S]+? from ['"].+['"]\s*$/gm, '')
  const evaluate = () => new Function('dependencies', `
    const { ${Object.keys(dependencies).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name)).join(', ')} } = dependencies
    ${body}
    return {
      heroAnswer, finalCtaText, directory, tasks, plans, limits, faqItems, setupSteps, author, authorPath,
      publicAssetUrl, verifiedAt, verifiedLabel, trialLabel, groupIcons, availabilityClass, sectionNav, groupCountLabel,
      primaryCta, ctaWithRef, seoTitle, seoDescription, screenshotList, PLAN_ITEM_SEPARATOR,
    }
  `)(dependencies)
  let page: ReturnType<typeof evaluate>
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/templates', name: 'templates', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(sfc.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({
    setup() {
      page = evaluate()
      return page
    },
    render,
  })
  const warnings: string[] = []
  app.config.warnHandler = (message) => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  }))
  for (const name of ['Icon', 'LandingIcon']) app.component(name, { render: () => Vue.h('span') })
  app.component('CaptureSources', CaptureSources)
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  const html = await renderToString(app)
  const schema = (key: string) => JSON.parse(Vue.unref(heads[0].script.find((item) => item.key === key)!.innerHTML))
  return { html, page: page!, metadata: metadata[0], schema, warnings }
}

const decode = (text: string) => text
  .replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const textOf = (markup: string) => decode(markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const squash = (text: string) => text.replace(/\s+/g, ' ').trim()

// One card's markup: from its <li> to the next card or the end of its section.
const cardMarkup = (html: string, id: string) => {
  const start = html.indexOf(`<li id="int-${id}"`)
  if (start === -1) return null
  const next = html.indexOf('<li id="int-', start + 1)
  const sectionEnd = html.indexOf('</section>', start)
  return html.slice(start, next === -1 ? sectionEnd : Math.min(next, sectionEnd))
}

describe('/integrations page', () => {
  it('renders one heading, the answer first, and the byline with the check date', async () => {
    const { html, warnings } = await renderDirectoryPage()
    expect(warnings).toEqual([])
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(textOf(html)).toContain('אינטגרציות לטפסים ב-Formy: מה מתחבר, איך ובאיזה מסלול')
    expect(textOf(html)).toContain('9 חיבורים מובנים בטופס עצמו')
    expect(html).toContain(`datetime="${INTEGRATIONS_DIRECTORY_VERIFIED_AT}"`)
    expect(html).toContain(`href="${TOMER_GAL.path}"`)
    expect(html).toContain('href="/editorial-policy"')
  })

  it('renders every card with its plan, how it connects, and its pages', async () => {
    const { html, page } = await renderDirectoryPage()
    const directory = Vue.unref(page.directory) as ReturnType<typeof resolveIntegrationsDirectory>
    for (const entry of directory.entries) {
      const card = cardMarkup(html, entry.id)
      expect(card, entry.id).toBeTruthy()
      const text = textOf(card!)
      for (const part of [entry.name, entry.availability.label, entry.viaLabel, entry.does, entry.connect, entry.limit]) {
        expect(text, `${entry.id}: ${part}`).toContain(squash(part))
      }
      if (entry.buyer) expect(card, entry.id).toContain(`href="${entry.buyer.path}"`)
      if (entry.guide) expect(card, entry.id).toContain(`href="${entry.guide.path}"`)
    }
    for (const step of INTEGRATION_SETUP_STEPS) expect(textOf(html)).toContain(step)
    expect(html).toContain('href="/blog/make-vs-zapier-vs-n8n"')
  })

  it('shows each screenshot as a sized, lazy <picture> with its alt text and caption, the tab as the primary image', async () => {
    const { html, page, schema } = await renderDirectoryPage()
    const decoded = decode(html.replace(/<!--[\s\S]*?-->/g, ''))
    // Each capture's box in the setup section: the tab across the max-w-4xl
    // column, the catalogue and the events history side by side from md.
    const half = '(min-width: 944px) 432px, (min-width: 768px) calc(50vw - 40px), calc(100vw - 2.5rem)'
    const sizes: Record<string, string> = {
      tab: '(min-width: 944px) 896px, calc(100vw - 2.5rem)',
      catalog: half,
      events: half,
    }
    expect(Object.fromEntries((page.screenshotList as Array<{ key: string, sizes: string }>).map((shot) => [shot.key, shot.sizes]))).toEqual(sizes)
    for (const [key, shot] of Object.entries(INTEGRATION_SCREENSHOTS)) {
      expect(decoded, key).toContain(`${captureSourcesHtml(shot, sizes[key])}<img`)
      const img = decoded.match(new RegExp(`<img[^>]+src="${shot.jpg}"[^>]*>`))?.[0]
      expect(img, shot.jpg).toBeDefined()
      expect(img).toContain(`width="${shot.width}"`)
      expect(img).toContain(`height="${shot.height}"`)
      expect(img).toContain(`alt="${shot.alt}"`)
      expect(img).toContain('loading="lazy"')
      expect(textOf(html)).toContain(shot.caption)
    }
    // They sit in the setup section, after its numbered steps.
    expect(decoded.indexOf(`src="${INTEGRATION_SCREENSHOTS.tab.jpg}"`)).toBeGreaterThan(decoded.indexOf('id="setup"'))
    expect(decoded.indexOf(`src="${INTEGRATION_SCREENSHOTS.tab.jpg}"`)).toBeLessThan(decoded.indexOf('id="tasks"'))
    expect(schema('integrations-collection-jsonld').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${INTEGRATION_SCREENSHOTS.tab.jpg}`,
      width: INTEGRATION_SCREENSHOTS.tab.width,
      height: INTEGRATION_SCREENSHOTS.tab.height,
      caption: INTEGRATION_SCREENSHOTS.tab.caption,
    })
  })

  it('shows what does not connect yet, and nothing switched off as available', async () => {
    const { html } = await renderDirectoryPage()
    const text = textOf(html)
    expect(text).toContain('מה עוד לא מתחבר, נכון ל-12 בנובמבר 2026')
    expect(html).toContain('id="limit-no-payments"')
    expect(html).toContain('href="/integrations/how-to-add-a-payment-field-and-start-accepting-payments-with-stripe"')
    expect(text).not.toMatch(/בזמן אמת|תוך שניות|מיידי/)
  })

  // The coordinator, 20 Nov 2026 (14:42, item 4): a run of Latin names joined by "·" ran together on screen. An RLM
  // after each "·" keeps them in reading order; the head strip (plugins/seo-head-bidi-strip.js) takes it out of the
  // FAQPage, which this harness reads before that strip.
  it('puts an RLM after each "·" in the plans table and the plans FAQ', async () => {
    const { html, schema } = await renderDirectoryPage()
    const table = /<section id="plans"[\s\S]*?<\/section>/.exec(html)![0]
    expect(table).toContain(' ·\u200F ')
    expect(table).not.toMatch(/·(?!\u200F)/)
    const answer = schema('integrations-faq-jsonld').mainEntity
      .find((item: { name: string }) => item.name === 'איזה מסלול צריך לכל חיבור?').acceptedAnswer.text as string
    expect(answer).toContain(' ·\u200F ')
    expect(answer).not.toMatch(/·(?!\u200F)/)
    expect(stripBidiMarks(answer)).not.toMatch(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/)
    expect(directoryLib.PLAN_ITEM_SEPARATOR).toBe(' ·\u200F ')
  })

  it('keeps the FAQPage, the ItemList and the page metadata equal to what is visible', async () => {
    const { html, page, schema, metadata } = await renderDirectoryPage()
    const faq = schema('integrations-faq-jsonld')
    const visible = [...html.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/g)].map(([, content]) => textOf(content))
    expect(faq.mainEntity).toHaveLength(visible.length)
    faq.mainEntity.forEach((item: { name: string, acceptedAnswer: { text: string } }, index: number) => {
      expect(visible[index]).toContain(item.name)
      expect(visible[index]).toContain(item.acceptedAnswer.text)
    })

    const list = schema('integrations-itemlist-jsonld')
    const directory = Vue.unref(page.directory) as ReturnType<typeof resolveIntegrationsDirectory>
    expect(list['@type']).toBe('ItemList')
    expect(list.itemListElement.map((item: { name: string }) => item.name)).toEqual(directory.entries.map((entry) => entry.name))
    for (const item of list.itemListElement) {
      if (item.url) expect(html).toContain(`href="${item.url.replace('https://formy.test', '')}"`)
    }

    const collection = schema('integrations-collection-jsonld')
    expect(collection['@type']).toBe('CollectionPage')
    expect(collection.dateModified).toBe(INTEGRATIONS_DIRECTORY_VERIFIED_AT)
    expect(collection.mainEntity).toEqual({ '@id': list['@id'] })
    expect(collection.author).toMatchObject({ '@type': 'Person', name: TOMER_GAL.name })
    expect(JSON.stringify(collection)).not.toMatch(/speakable|aggregateRating|review/)

    const title = Vue.unref(metadata.title) as string
    expect(title).toBe('אינטגרציות לטפסים: מה מתחבר, איך ובאיזה מסלול | Formy')
    expect(/^[\u0590-\u05FF]/.test(title)).toBe(true)
    expect(Vue.unref(metadata.description)).toBe(integrationsMetaDescription(directory, { ...live, limits: resolveIntegrationLimits(live) }))
  })

  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'register'],
  ])('enters the real flow with an allowlisted ref for %j', async (options, routeName) => {
    const { page } = await renderDirectoryPage(options)
    for (const ref of ['integrations_hero_primary', 'integrations_final_primary']) {
      expect(page.ctaWithRef(ref)).toEqual({ name: routeName, query: { ref } })
      expect(normalizeSignupRef(ref)).toBe(ref)
    }
  })

  it('links the section navigation to sections that exist', async () => {
    const { html, page } = await renderDirectoryPage()
    for (const item of Vue.unref(page.sectionNav) as { id: string }[]) expect(html).toContain(`id="${item.id}"`)
    // Links between marketing pages carry no ?ref= (client/lib/seo/internal-ref.js);
    // only the sign-up CTA does.
    expect(html).not.toMatch(/href="\/(?:features|integrations|blog|pricing|templates|solutions|compare|tools|videos|developers)\b[^"]*\?ref=/)
    expect(html).toContain('href="/register?ref=integrations_hero_primary"')
  })
})
