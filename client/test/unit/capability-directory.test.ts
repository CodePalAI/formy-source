import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { capabilities, DEPLOYMENT_SWITCHES } from '~/data/capabilities.js'
import blocksTypes from '~/data/blocks_types.json'
import {
  CAPABILITY_DIRECTORY_AUTHOR,
  CAPABILITY_DIRECTORY_VERIFIED_AT,
  CAPABILITY_JOBS,
  CAPABILITY_LIMITS,
  CAPABILITY_ROWS,
  DEPLOYMENT_FLAG_PATHS,
  OWNER_LABELS,
  OWNER_PAGES_ON_HOLD,
  PLANNED_OWNER_PATHS,
  SIGNING_PARTICIPANT_SAVE_LIMIT,
  TRIAL_WITHHELD_FEATURES,
  VERIFIED_DEPLOYMENT_STATE,
} from '~/data/seo/capability-directory.js'
import { howToVideoCatalog } from '~/data/seo/how-to-videos.catalog.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { TOMER_GAL } from '~/data/authors.js'
import {
  authorPagePath,
  buildCapabilityItemList,
  capabilityDirectoryLinks,
  CATALOGUE_OWNER_PREFIXES,
  formatLimitLadder,
  isLiveOwnerPath,
  LIVE_STATIC_OWNER_PATHS,
  planUnlocks,
  resolveAvailability,
  resolveDirectory,
  resolveLimits,
  resolveOwner,
} from '~/lib/seo/capability-directory.js'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'

/*
 * /features is the page an assistant or a buyer reads for "what can Formy do".
 * It is built from the in-product capability manifest so it cannot drift from
 * what the product says about itself, and every link on it is resolved, never
 * typed, so a planned page appears the build after it exists and a broken one
 * cannot. These tests hold both lines.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const stripGate = (gate: Record<string, unknown>) => Object.fromEntries(
  Object.entries(gate).filter(([key]) => ['feature', 'limit', 'deployment'].includes(key)),
)
const rowById = (id: string) => CAPABILITY_ROWS.find((row) => row.id === id)!
const allOwners = [
  ...CAPABILITY_ROWS.flatMap((row) => row.owners),
  ...CAPABILITY_LIMITS.flatMap((limit) => limit.owners),
]
const isCatalogue = (path: string) => CATALOGUE_OWNER_PREFIXES.some((prefix) => path.startsWith(prefix))
const videoPaths = new Set(howToVideoCatalog.map((video: { slug: string }) => `/videos/${video.slug}`))

describe('capability directory rows', () => {
  // A manifest entry added, removed or regated without its /features row fails
  // here. Fix it in client/data/seo/capability-directory.js: point an existing
  // row at the new id (`manifest: '<id>'`, gates copied verbatim) or add a row.
  // docs/seo/capability-directory.md has the details.
  const SYNC_HINT = 'sync client/data/seo/capability-directory.js with client/data/capabilities.js (docs/seo/capability-directory.md)'

  it('renders every manifest capability exactly once', () => {
    const manifestIds = capabilities.map((capability) => capability.id).sort()
    const rendered = CAPABILITY_ROWS.map((row) => row.manifest).filter(Boolean)

    expect([...rendered].sort(), SYNC_HINT).toEqual(manifestIds)
    expect(new Set(rendered).size).toBe(rendered.length)
  })

  it('copies each manifest gate verbatim', () => {
    for (const row of CAPABILITY_ROWS.filter((candidate) => candidate.manifest)) {
      const manifest = capabilities.find((capability) => capability.id === row.manifest)!
      expect(row.gates, `${row.id}: ${SYNC_HINT}`).toEqual((manifest.gates || []).map(stripGate))
    }
  })

  it('backs every row the manifest does not list with code that still exists', () => {
    for (const row of CAPABILITY_ROWS.filter((candidate) => !candidate.manifest)) {
      expect(row.evidence?.length, row.id).toBeGreaterThan(0)
      for (const path of row.evidence) {
        expect(existsSync(resolve(repoRoot, path)), `${row.id}: ${path}`).toBe(true)
      }
    }
  })

  it('gives every row a job, a Hebrew name and a line sized for a reader', () => {
    const jobs = new Set(CAPABILITY_JOBS.map((job) => job.id))
    const ids = CAPABILITY_ROWS.map((row) => row.id)

    expect(new Set(ids).size).toBe(ids.length)
    for (const row of CAPABILITY_ROWS) {
      expect(jobs.has(row.job), row.id).toBe(true)
      expect(row.name.trim().length, row.id).toBeGreaterThan(1)
      expect(row.line, row.id).toMatch(/[\u0590-\u05FF]/)
      expect(row.line.length, row.id).toBeGreaterThan(40)
      expect(row.line.length, row.id).toBeLessThan(400)
    }
    for (const job of CAPABILITY_JOBS) {
      expect(CAPABILITY_ROWS.some((row) => row.job === job.id), job.id).toBe(true)
    }
  })

  it('names only gates the pricing config and the deployment can answer', () => {
    const features = new Set(Object.keys(FALLBACK_PLAN_MATRIX.tiers.free.features))
    const limits = new Set(Object.keys(FALLBACK_PLAN_MATRIX.tiers.free.limits))
    const switches = new Set([...DEPLOYMENT_SWITCHES, ...Object.keys(DEPLOYMENT_FLAG_PATHS)])

    for (const row of CAPABILITY_ROWS) {
      for (const gate of [...row.gates, ...(row.planGates || [])]) {
        if (gate.feature) expect(features.has(gate.feature), `${row.id}: ${gate.feature}`).toBe(true)
        if (gate.limit) expect(limits.has(gate.limit), `${row.id}: ${gate.limit}`).toBe(true)
        if (gate.deployment) {
          expect(switches.has(gate.deployment), `${row.id}: ${gate.deployment}`).toBe(true)
          expect(typeof VERIFIED_DEPLOYMENT_STATE[gate.deployment], `${row.id}: ${gate.deployment}`).toBe('boolean')
        }
      }
      for (const detail of row.details || []) {
        if (detail.feature) expect(features.has(detail.feature), `${row.id}: ${detail.feature}`).toBe(true)
        if (detail.freeLimit) expect(limits.has(detail.freeLimit), `${row.id}: ${detail.freeLimit}`).toBe(true)
      }
    }
    for (const feature of TRIAL_WITHHELD_FEATURES) expect(features.has(feature), feature).toBe(true)
    expect(CAPABILITY_DIRECTORY_VERIFIED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('says "more than 20 field types" only while the palette offers them', () => {
    const inputs = Object.values(blocksTypes as Record<string, { is_input?: boolean, name: string }>)
      .filter((block) => block.is_input && block.name !== 'payment')
    expect(rowById('field-types').line).toContain('יותר מ-20')
    expect(inputs.length).toBeGreaterThan(20)
  })
})

describe('capability directory links', () => {
  it('names only owner pages that exist, are planned, or are on hold', () => {
    for (const path of allOwners) {
      expect(OWNER_LABELS[path], `label for ${path}`).toBeTruthy()
      if (path.startsWith('/videos/')) {
        expect(videoPaths.has(path), path).toBe(true)
      } else if (isCatalogue(path)) {
        expect(linkResolves(path), path).toBe(true)
      } else {
        const known = LIVE_STATIC_OWNER_PATHS.has(path)
          || PLANNED_OWNER_PATHS.includes(path)
          || Object.prototype.hasOwnProperty.call(OWNER_PAGES_ON_HOLD, path)
        expect(known, path).toBe(true)
      }
    }
  })

  it('links every page it renders to a route that resolves today', () => {
    for (const path of capabilityDirectoryLinks()) {
      if (path.startsWith('/videos/')) expect(videoPaths.has(path), path).toBe(true)
      else expect(linkResolves(path), path).toBe(true)
    }
  })

  it('pre-registers each planned capability page, and links it only once it is live', () => {
    const planned = PLANNED_OWNER_PATHS.filter((path) => path.startsWith('/features/'))
    expect(planned).toEqual(expect.arrayContaining([
      '/features/calculated-fields',
      '/features/repeatable-items',
      '/features/prefilled-links',
      '/features/quote-acceptance',
      '/features/form-access-controls',
      '/features/barcode-scanner-field',
      '/features/conversion-tracking',
      '/features/responses-and-exports',
      '/features/ai-form-assistant',
      '/features/ai-assistants',
      '/features/google-drive-integration',
    ]))

    for (const path of planned) {
      const rows = CAPABILITY_ROWS.filter((row) => row.owners.includes(path))
      expect(rows.length, `${path} is named by a row`).toBeGreaterThan(0)

      const without = new Set([...LIVE_STATIC_OWNER_PATHS].filter((candidate) => candidate !== path))
      const withIt = new Set([...without, path])
      for (const row of rows) {
        expect(resolveOwner(row.owners, { live: without })?.path, row.id).not.toBe(path)
        if (row.owners[0] === path) {
          expect(resolveOwner(row.owners, { live: withIt })?.path, row.id).toBe(path)
        }
      }
    }
  })

  it('never links a page whose copy is on hold', () => {
    const linked = new Set(capabilityDirectoryLinks())
    for (const path of Object.keys(OWNER_PAGES_ON_HOLD)) {
      expect(isLiveOwnerPath(path), path).toBe(false)
      expect(linked.has(path), path).toBe(false)
    }

    // The list is empty while every feature page is truthful; the mechanism
    // still has to skip a held page and fall through to the next owner.
    const hold = { '/features/webhooks': 'held in this test' }
    expect(isLiveOwnerPath('/features/webhooks', { hold })).toBe(false)
    expect(resolveOwner(['/features/webhooks', '/features/zapier-make-integration'], { hold })?.path)
      .toBe('/features/zapier-make-integration')
  })

  it('points the connect group at the integrations directory', () => {
    const connect = resolveDirectory().jobs.find((job) => job.id === 'connect')!
    expect(connect.hub?.path).toBe('/integrations')
    expect(linkResolves('/integrations')).toBe(true)
  })

  it('links the feature pages the hub used to leave orphaned, unless held for the truth audit', () => {
    const linked = new Set(capabilityDirectoryLinks())
    const formerOrphans = [
      // crm-integration, form-templates, monday-integration and slack-integration
      // merged into other pages on 26 Nov 2026 (the 4 Nov helpful content verdicts).
      'appointment-booking', 'form-analytics', 'hebrew-rtl-forms',
      'payment-forms', 'save-and-resume', 'team-collaboration', 'webhooks',
    ].map((slug) => `/features/${slug}`)

    for (const path of formerOrphans) {
      if (Object.prototype.hasOwnProperty.call(OWNER_PAGES_ON_HOLD, path)) continue
      expect(linked.has(path), path).toBe(true)
    }
  })

  it('bylines the shared author record and links the author page while it is live', () => {
    expect(CAPABILITY_DIRECTORY_AUTHOR).toBe(TOMER_GAL)
    expect(authorPagePath()).toBe(LIVE_STATIC_OWNER_PATHS.has(TOMER_GAL.path) ? TOMER_GAL.path : null)
    expect(authorPagePath({ live: new Set() })).toBeNull()
  })
})

describe('capability directory availability', () => {
  const flags = (overrides: Record<string, unknown>) => overrides

  it('reads each tier from the pricing config', () => {
    expect(resolveAvailability(rowById('repeatable-group')).tier).toBe('basic')
    expect(resolveAvailability(rowById('form-analytics')).tier).toBe('basic')
    expect(resolveAvailability(rowById('file-upload')).tier).toBe('lite')
    expect(resolveAvailability(rowById('conditional-logic')).tier).toBe('free')

    const drive = resolveDirectory().rows.find((row) => row.id === 'google-drive')!
    expect(drive.availability.tier).toBe('lite')
    expect(drive.details.map((detail) => detail.text).join(' ')).toContain('בייסיק ומעלה')
  })

  it('marks what the signature trial holds back', () => {
    expect(resolveAvailability(rowById('bulk-send')).trialWithheld).toBe(true)
    expect(resolveAvailability(rowById('team-members')).trialWithheld).toBe(true)
    expect(resolveAvailability(rowById('file-upload')).trialWithheld).toBe(false)
  })

  it('follows deployment switches published by the feature-flags endpoint', () => {
    const domain = rowById('custom-domain')
    expect(resolveAvailability(domain, { flags: flags({ custom_domains: false }) }).status).toBe('unavailable')
    expect(resolveAvailability(domain, { flags: flags({ custom_domains: true }) })).toMatchObject({ status: 'available', tier: 'basic' })

    const sms = rowById('sms-notifications')
    expect(resolveAvailability(sms, { flags: flags({ messaging: { sms: false } }) }).status).toBe('unavailable')
    expect(resolveAvailability(sms, { flags: flags({ messaging: { sms: true } }) }).tier).toBe('lite')

    const drive = rowById('google-drive')
    expect(resolveAvailability(drive, {
      flags: flags({ integrations: { google_drive: false }, integrations_configured: { google_drive: true } }),
    }).status).toBe('unavailable')
  })

  it('says what a switched-off capability means instead of describing its setup', () => {
    const off = resolveDirectory({ flags: { custom_domains: false } }).rows.find((row) => row.id === 'custom-domain')!
    expect(off.availability.status).toBe('unavailable')
    expect(off.line).toBe(rowById('custom-domain').unavailableLine)
    expect(off.details).toEqual([])

    const on = resolveDirectory({ flags: { custom_domains: true } }).rows.find((row) => row.id === 'custom-domain')!
    expect(on.availability.tier).toBe('basic')
    expect(on.line).toContain('כשהיכולת זמינה בשירות')
  })

  it('never calls a signing round unlimited: plans without a cap still stop at the save limit', () => {
    const rule = readFileSync(resolve(repoRoot, 'api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php'), 'utf8')
      .match(/'steps'\s*=>\s*\[[^\]]*'max:(\d+)'/)
    expect(rule).not.toBeNull()
    expect(SIGNING_PARTICIPANT_SAVE_LIMIT).toBe(Number(rule![1]))

    const signing = resolveDirectory().rows.find((row) => row.id === 'signing-flow')!
    const ladder = signing.details.map((detail) => detail.text).join(' ')
    const { tiers } = FALLBACK_PLAN_MATRIX
    for (const tier of ['free', 'lite', 'basic'] as const) {
      expect(ladder).toContain(`: ${tiers[tier].limits.max_signing_steps}`)
    }
    expect(tiers.pro.limits.max_signing_steps).toBeNull()
    expect(ladder).toContain(`פרו ומעלה: עד ${SIGNING_PARTICIPANT_SAVE_LIMIT}`)
    expect(ladder).not.toContain('בלי מכסה')
    expect(planUnlocks(resolveDirectory().rows).flatMap((entry) => entry.items).join(' ')).not.toContain('בלי מגבלת שלבים')
  })

  it('gives Unlimited no monthly quota of AI requests or messages, since a contract pools both by the year', () => {
    const contract = readFileSync(resolve(repoRoot, 'api/app/Models/Enterprise/EnterpriseContract.php'), 'utf8')
    expect(contract).toMatch(/POOLED_METRICS = \[self::METRIC_AI, self::METRIC_MESSAGES\]/)
    const { tiers } = FALLBACK_PLAN_MATRIX
    expect(tiers.enterprise.limits.ai_generations_per_month).toBeNull()
    expect(tiers.enterprise.limits.messaging_credits_per_month).toBeNull()
    expect(formatLimitLadder('ai_generations_per_month')).toMatch(/: בלי מכסה חודשית$/)
    expect(formatLimitLadder('messaging_credits_per_month')).toMatch(/: בלי מכסה חודשית$/)
    // Signed documents aren't pooled: Unlimited has no quota of them at all.
    expect(formatLimitLadder('signed_submissions_limit')).toMatch(/: בלי מכסה$/)
    const unlocks = planUnlocks(resolveDirectory().rows).flatMap((entry) => entry.items)
    expect(unlocks).toContain('בקשות AI בלי מכסה חודשית')
    expect(unlocks).toContain('הודעות SMS בלי מכסה חודשית')
  })

  // 2026-11-20 (lane H, H1c): OpenAI's terms could not be read (provisional verdict 1) and the Claude plan fact showed no
  // read date here, so the directory names neither assistant's plans; it tells the reader to check them (the
  // coordinator's ruling of 20 Nov 2026, item 1).
  it('names no assistant\'s plans, and tells the reader where to check them', () => {
    const line = rowById('connect-ai-assistants').line
    expect(line).not.toMatch(/Business|Enterprise|Edu|לקריאה ולשליפה בלבד|בכל מסלולי Claude/)
    expect(line).toContain('באיזה מסלול של Claude או של ChatGPT אפשר להוסיף מחבר מותאם, בודקים בכל אחד מהם')
  })

  it('prices an extra seat from the plan matrix', () => {
    const team = resolveDirectory().rows.find((row) => row.id === 'team-members')!
    const { monthly, yearly } = FALLBACK_PLAN_MATRIX.extra_seat_price
    expect(team.details.map((detail) => detail.text)).toContain(`מושב נוסף: ₪${monthly} לחודש, או ₪${yearly} לחודש בחיוב שנתי`)
  })

  it('falls back to the verified production state when a switch is not published', () => {
    expect(resolveAvailability(rowById('custom-domain')).status).toBe(VERIFIED_DEPLOYMENT_STATE.custom_domains ? 'available' : 'unavailable')
    expect(resolveAvailability(rowById('response-pdf')).status).toBe(VERIFIED_DEPLOYMENT_STATE.pdf ? 'available' : 'unavailable')
  })

  it('keeps pilots out of the plan ladder and lists Morning on Basic', () => {
    expect(resolveAvailability(rowById('document-studio')).status).toBe('pilot')
    expect(resolveAvailability(rowById('morning-invoices'))).toMatchObject({ status: 'available', tier: 'basic' })

    const unlocks = planUnlocks(resolveDirectory().rows)
    expect(unlocks.flatMap((entry) => entry.items).join(' ')).not.toContain('סטודיו מסמכים')
    expect(unlocks.find((entry) => entry.tier === 'basic')?.items.some((item) => item.includes('מורנינג'))).toBe(true)
    expect(unlocks.find((entry) => entry.tier === 'lite')?.items).toContain('שליחה מרוכזת')
  })

  it('withdraws a "Formy does not" statement once production says otherwise', () => {
    const ids = (overrides: Record<string, unknown>) => resolveLimits({ flags: overrides }).map((limit) => limit.id)

    expect(ids({ payments: { enabled: false } })).toContain('no-payments')
    expect(ids({ payments: { enabled: true } })).not.toContain('no-payments')
    expect(ids({ messaging: { whatsapp: true } })).not.toContain('no-whatsapp-sending')
    expect(ids({ custom_domains: true })).not.toContain('no-custom-domain')
    expect(ids({})).toContain('no-sso')
  })
})

describe('capability directory page', () => {
  const page = read('pages/features/index.vue')

  it('builds its list and structured data from the directory, not from literals', () => {
    expect(page).toContain('resolveDirectory(')
    expect(page).toContain('buildCapabilityItemList(')
    expect(page).not.toMatch(/to="\/features\//)
    expect(page).not.toMatch(/to:\s*'\/features\//)
  })

  it('keeps the ItemList equal to the visible rows', () => {
    const { rows } = resolveDirectory()
    const list = buildCapabilityItemList(rows, { origin: 'https://formy.co.il', id: 'x#capabilities', name: 'x' })

    expect(list.numberOfItems).toBe(rows.length)
    expect(list.itemListElement.map((item: { name: string }) => item.name)).toEqual(rows.map((row) => row.name))
    list.itemListElement.forEach((item: { url?: string, description: string }, index: number) => {
      const row = rows[index]
      expect(item.url).toBe(row.owner ? `https://formy.co.il${row.owner.path}` : undefined)
      expect(item.description).toContain(row.availability.label)
    })
  })
})
