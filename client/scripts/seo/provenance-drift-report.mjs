#!/usr/bin/env node
/**
 * Page-provenance drift report (SEO + GEO plan item #2). Weekly, in
 * .github/workflows/seo-nightly.yml.
 *
 * Every indexable marketing page records the capabilities its claims depend
 * on, the day those claims were last checked against production, its author
 * and its approval (docs/seo/page-brief-and-definition-of-done.md, "Page
 * provenance"). Products change under pages: a switch is turned off, a
 * capability is renamed, a check grows old. This report lists:
 *
 *   1. capabilities a page cites that production has switched off: the page
 *      must present them as unavailable;
 *   2. capability ids nothing records (a typo, or a capability that is gone);
 *   3. capabilities the manifest does not record yet;
 *   4. pages last checked more than 180 days ago (--stale-days);
 *   5. pages nobody has checked yet (`lastVerified: null`);
 *   6. missing or malformed records;
 *   7. page briefs that disagree with their page's record;
 *   8. capabilities behind a production switch that is on today, with the
 *      pages to re-check the day it flips;
 *   9. shipped (manifest) capabilities no marketing page cites.
 *
 * It is a worklist, not a gate: it NEVER fails. Every problem, including its
 * own errors, is written into the report, and the exit code is always 0.
 *
 * Usage, from client/:
 *   npm run seo:provenance
 *   npm run seo:provenance -- --json
 *   npm run seo:provenance -- --out ../tmp/provenance.md
 *   node scripts/seo/provenance-drift-report.mjs --offline        # the verified production state, no network
 *   node scripts/seo/provenance-drift-report.mjs --flags-file flags.json
 *   node scripts/seo/provenance-drift-report.mjs --stale-days 180 --today 2026-10-16
 *   node scripts/seo/provenance-drift-report.mjs --out "$GITHUB_STEP_SUMMARY" --json-out drift.json
 *
 * It imports only the repository's own modules, never an npm package, so it
 * runs in CI without `npm ci`.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const DEFAULT_FLAGS_URL = 'https://formy.co.il/api/content/feature-flags'
export const DEFAULT_SITEMAP_URL = 'https://formy.co.il/sitemap.xml'
const FETCH_TIMEOUT_MS = 15_000

function parseArgs(argv) {
  const options = { json: false, offline: false, out: null, jsonOut: null, flagsFile: null, flagsUrl: DEFAULT_FLAGS_URL, sitemapUrl: DEFAULT_SITEMAP_URL, staleDays: null, today: null }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => argv[++index]
    if (arg === '--json') options.json = true
    else if (arg === '--offline') options.offline = true
    else if (arg === '--out') options.out = next()
    else if (arg === '--json-out') options.jsonOut = next()
    else if (arg === '--flags-file') options.flagsFile = next()
    else if (arg === '--flags-url') options.flagsUrl = next()
    else if (arg === '--sitemap-url') options.sitemapUrl = next()
    else if (arg === '--stale-days') options.staleDays = Number(next())
    else if (arg === '--today') options.today = next()
  }
  return options
}

/** The live feature flags, or `{}` with the reason they could not be read. */
export async function readProductionFlags({ offline = false, flagsFile = null, flagsUrl = DEFAULT_FLAGS_URL } = {}) {
  if (flagsFile) {
    try {
      return { flags: JSON.parse(readFileSync(flagsFile, 'utf8')), source: `file ${flagsFile}`, error: null }
    } catch (error) {
      return { flags: {}, source: 'verified production state', error: `could not read ${flagsFile}: ${error.message}` }
    }
  }
  if (offline) return { flags: {}, source: 'verified production state', error: '--offline' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(flagsUrl, { signal: controller.signal, headers: { accept: 'application/json' } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return { flags: await response.json(), source: flagsUrl, error: null }
  } catch (error) {
    return { flags: {}, source: 'verified production state', error: `${flagsUrl}: ${error.message}` }
  } finally {
    clearTimeout(timer)
  }
}

async function fetchText(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.text()
  } finally {
    clearTimeout(timer)
  }
}

const sitemapLocations = (xml) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)]
  .map((match) => match[1].replace(/&amp;/g, '&'))

/**
 * The paths the live sitemap advertises (following a sitemap index one level),
 * or null with the reason it could not be read. Lets the report notice a URL
 * family the inventory does not know yet.
 */
export async function readLiveSitemapPaths({ offline = false, sitemapUrl = DEFAULT_SITEMAP_URL } = {}) {
  if (offline) return { paths: null, error: '--offline' }
  try {
    const xml = await fetchText(sitemapUrl)
    const nested = /<sitemapindex[\s>]/i.test(xml)
      ? (await Promise.all(sitemapLocations(xml).map(fetchText))).flatMap(sitemapLocations)
      : sitemapLocations(xml)
    const paths = nested.map((loc) => new URL(loc).pathname.replace(/(.)\/$/, '$1'))
    return { paths: [...new Set(paths)], error: null }
  } catch (error) {
    return { paths: null, error: `${sitemapUrl}: ${error.message}` }
  }
}

const code = (value) => `\`${value}\``
const cell = (value) => String(value).replace(/\|/g, '\\|')

function groupByCapability(assessments, key) {
  const groups = new Map()
  for (const assessment of assessments) {
    for (const item of assessment[key]) {
      const id = `${item.id}${item.switch ? ` ${item.switch}` : ''}`
      if (!groups.has(id)) groups.set(id, { ...item, pages: [] })
      groups.get(id).pages.push(assessment.url)
    }
  }
  return [...groups.values()].sort((a, b) => b.pages.length - a.pages.length || a.id.localeCompare(b.id))
}

const pageList = (pages, limit = 8) => {
  const shown = pages.slice(0, limit).map(code).join(', ')
  return pages.length > limit ? `${shown} and ${pages.length - limit} more` : shown
}

/**
 * The report's data: every page's assessment, grouped into the nine
 * sections. Pure apart from the inputs it is given.
 */
export function buildDriftReport({ pages, index, manifestIds, isEnabled, switchSource = () => 'live', briefs = new Map(), redundantCode = [], housekeeping = [], livePaths = null, today, staleAfterDays, assessPage, briefDisagreements }) {
  const covered = pages.filter((page) => page.origin !== 'exempt')
  const assessments = covered.map((page) => ({ ...assessPage(page, index, { isEnabled, today, staleAfterDays }), origin: page.origin, source: page.source, definition: page.definition }))

  const families = new Map()
  for (const assessment of assessments) {
    const family = families.get(assessment.family) || { family: assessment.family, pages: 0, verified: 0, unverified: 0, stale: 0, missing: 0 }
    family.pages += 1
    if (!pages.find((page) => page.url === assessment.url)?.record) family.missing += 1
    else if (assessment.unverified) family.unverified += 1
    else family.verified += 1
    if (assessment.stale) family.stale += 1
    families.set(assessment.family, family)
  }

  // /features lists every manifest entry by construction, so it does not
  // count as a page of a capability's own.
  const cited = new Set(covered
    .filter((page) => page.origin !== 'capability-directory')
    .flatMap((page) => page.record?.capabilities || []))

  const briefMismatches = []
  for (const [url, brief] of briefs) {
    const page = pages.find((candidate) => candidate.url === url)
    if (!page) {
      briefMismatches.push({ url, brief: brief.path, issues: ['no indexable page has this URL'] })
      continue
    }
    const issues = briefDisagreements(page.record, brief)
    if (issues.length) briefMismatches.push({ url, brief: brief.path, issues })
  }

  const switches = new Map()
  for (const assessment of assessments) {
    for (const { id, switch: name } of [...assessment.behindSwitch, ...assessment.offInProduction]) {
      if (!switches.has(name)) switches.set(name, { switch: name, on: isEnabled(name), source: switchSource(name), capabilities: new Set(), pages: new Set() })
      switches.get(name).capabilities.add(id)
      switches.get(name).pages.add(assessment.url)
    }
  }

  return {
    totals: {
      urls: pages.length,
      covered: covered.length,
      exempt: pages.length - covered.length,
      withRecord: covered.filter((page) => page.record).length,
      verified: assessments.filter((assessment) => !assessment.unverified && assessment.problems.length === 0).length,
    },
    families: [...families.values()].sort((a, b) => b.pages - a.pages),
    offInProduction: groupByCapability(assessments, 'offInProduction'),
    unknown: assessments.filter((assessment) => assessment.unknown.length).map(({ url, unknown }) => ({ url, ids: unknown })),
    aliases: groupByCapability(assessments, 'aliases'),
    notInManifest: groupByCapability(assessments, 'notInManifest').map((group) => ({ ...group, evidence: index.get(group.id)?.evidence || [] })),
    stale: assessments.filter((assessment) => assessment.stale).sort((a, b) => b.ageDays - a.ageDays)
      .map(({ url, lastVerified, ageDays }) => ({ url, lastVerified, ageDays })),
    unverified: assessments.filter((assessment) => assessment.unverified).map(({ url, family, definition }) => ({ url, family, definition })),
    malformed: assessments.filter((assessment) => assessment.problems.length).map(({ url, problems }) => ({ url, problems })),
    briefMismatches,
    switches: [...switches.values()].map((entry) => ({ ...entry, capabilities: [...entry.capabilities].sort(), pages: [...entry.pages] }))
      .sort((a, b) => Number(a.on) - Number(b.on) || a.switch.localeCompare(b.switch)),
    uncited: manifestIds.filter((id) => !cited.has(id)).sort(),
    // A URL production advertises that no inventory family produces: a new
    // route family, which needs its records and a place in
    // scripts/seo/page-provenance-inventory.mjs.
    unmodeled: livePaths ? livePaths.filter((path) => !pages.some((page) => page.url === path)).sort() : null,
    redundantCode,
    housekeeping,
    exempt: pages.filter((page) => page.origin === 'exempt').map(({ url, exempt }) => ({ url, reason: exempt })),
    // Every covered page, for the machine-readable copy (the Markdown leaves it out).
    pages: assessments.map(({ url, family, origin, lastVerified, ageDays, stale }) => ({
      url,
      family,
      origin,
      capabilities: pages.find((page) => page.url === url)?.record?.capabilities ?? null,
      lastVerified,
      ageDays,
      stale,
    })),
  }
}

export function renderMarkdown(report, { generatedAt, today, staleAfterDays, flags, sitemap }) {
  const lines = []
  const push = (...items) => lines.push(...items)
  const details = (summary, body) => push('<details>', `<summary>${summary}</summary>`, '', ...body, '', '</details>', '')

  push('# Page provenance drift report', '')
  push(`Generated ${generatedAt}. Re-check window: ${staleAfterDays} days (today ${today}).`)
  push(`Production switches: ${flags.error ? `**${flags.source}** (live flags unavailable: ${flags.error})` : `live from ${flags.source}${flags.version ? `, version ${code(String(flags.version).slice(0, 9))}` : ''}`}.`)
  push(`Live sitemap: ${sitemap?.compared ? `${sitemap.urls} URLs compared with the inventory` : `not compared (${sitemap?.error || 'unavailable'})`}.`)
  push('', 'A worklist, not a gate: nothing here fails a build. How to fix each kind of finding: docs/seo/page-brief-and-definition-of-done.md, "Page provenance".', '')

  const { totals } = report
  push(`**${totals.urls}** indexable marketing URLs: ${totals.covered} carry provenance (${totals.withRecord} with a record), ${totals.exempt} are exempt. **${totals.verified}** have claims checked against production.`, '')
  push('| Family | Pages | Checked | Never checked | Over the window | No record |', '| --- | ---: | ---: | ---: | ---: | ---: |')
  for (const family of report.families) {
    push(`| ${family.family} | ${family.pages} | ${family.verified} | ${family.unverified} | ${family.stale} | ${family.missing} |`)
  }
  push('')

  push('## 1. Capabilities switched off in production', '')
  if (!report.offInProduction.length) push('None.', '')
  else {
    push('Each page must present these as unavailable today, and be re-checked the day the switch turns on.', '')
    push('| Capability | Switch | Pages |', '| --- | --- | --- |')
    for (const group of report.offInProduction) push(`| ${code(group.id)} | ${code(group.switch)} | ${group.pages.length}: ${pageList(group.pages)} |`)
    push('')
  }

  push('## 2. Capability ids nothing records', '')
  if (!report.unknown.length && !report.aliases.length) push('None.', '')
  for (const { url, ids } of report.unknown) push(`- ${code(url)}: ${ids.map(code).join(', ')}`)
  for (const group of report.aliases) push(`- ${code(group.id)} is the /features row of ${code(group.canonical)}: cite ${code(group.canonical)} (${pageList(group.pages)})`)
  if (report.unknown.length || report.aliases.length) push('')

  push('## 3. Capabilities the manifest does not record', '')
  if (!report.notInManifest.length) push('None.', '')
  else {
    push('Shipped, but the in-product assistant has no manifest entry for them (client/data/capabilities.js).', '')
    push('| Capability | Recorded in | Pages |', '| --- | --- | ---: |')
    for (const group of report.notInManifest) {
      const where = group.kind === 'directory' ? '/features directory row' : 'CODE_CAPABILITIES'
      push(`| ${code(group.id)} | ${where} | ${group.pages.length} |`)
    }
    push('')
  }

  push(`## 4. Last checked more than ${staleAfterDays} days ago`, '')
  if (!report.stale.length) push('None.', '')
  else {
    push('| Page | Last checked | Days |', '| --- | --- | ---: |')
    for (const page of report.stale) push(`| ${code(page.url)} | ${page.lastVerified} | ${page.ageDays} |`)
    push('')
  }

  push('## 5. Never checked against production', '')
  if (!report.unverified.length) push('None.', '')
  else {
    const byFamily = new Map()
    for (const page of report.unverified) byFamily.set(page.family, [...(byFamily.get(page.family) || []), page])
    for (const [family, entries] of [...byFamily].sort((a, b) => b[1].length - a[1].length)) {
      const note = family === 'templates'
        ? ` (${entries.filter((entry) => entry.definition === 'api').length} whose form definition lives in the API, so only \`templates\` is cited)`
        : ''
      details(`${family}: ${entries.length}${note}`, entries.map((entry) => `- ${code(entry.url)}`))
    }
  }

  push('## 6. Missing or malformed records', '')
  const unmodeled = report.unmodeled || []
  if (!report.malformed.length && !unmodeled.length) push('None.', '')
  for (const { url, problems } of report.malformed) push(`- ${code(url)}: ${problems.map(cell).join('; ')}`)
  for (const url of unmodeled) push(`- ${code(url)}: in the live sitemap, but no family of scripts/seo/page-provenance-inventory.mjs produces it`)
  if (report.malformed.length || unmodeled.length) push('')
  if (report.unmodeled === null) push('_The live sitemap was not compared._', '')

  push('## 7. Briefs that disagree with the record', '')
  if (!report.briefMismatches.length) push('None.', '')
  for (const { url, brief, issues } of report.briefMismatches) push(`- ${code(url)} (${brief}): ${issues.join('; ')}`)
  if (report.briefMismatches.length) push('')

  push('## 8. Production switches the pages depend on', '')
  if (!report.switches.length) push('None.', '')
  else {
    push('Every deployment switch defaults to off in api/config. Re-check these pages the day a switch changes.', '')
    push('| Switch | Production | Read from | Capabilities | Pages |', '| --- | --- | --- | --- | ---: |')
    for (const entry of report.switches) {
      push(`| ${code(entry.switch)} | ${entry.on ? 'on' : '**off**'} | ${entry.source} | ${entry.capabilities.map(code).join(', ')} | ${entry.pages.length} |`)
    }
    push('')
  }

  push('## 9. Shipped capabilities only the /features directory cites', '')
  push(report.uncited.length ? `Manifest entries no other marketing page describes yet: ${report.uncited.map(code).join(', ')}` : 'None.', '')

  const housekeeping = [
    ...(report.redundantCode.length
      ? [`CODE_CAPABILITIES entries the manifest or the directory now records; delete them from client/data/seo/page-provenance.js: ${report.redundantCode.map(code).join(', ')}`]
      : []),
    ...(report.housekeeping || []),
  ]
  if (housekeeping.length) {
    push('## Housekeeping', '')
    for (const note of housekeeping) push(`- ${note}`)
    push('')
  }

  details(`Exempt pages (${report.exempt.length})`, report.exempt.map(({ url, reason }) => `- ${code(url)}: ${reason}`))
  return lines.join('\n')
}

/**
 * Builds the report and writes it. Resolves to `{ exitCode: 0, output }`
 * whatever happened: an error becomes the report's text.
 */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout } = {}) {
  const options = parseArgs(argv)
  const generatedAt = new Date().toISOString()
  let output
  let json = null
  try {
    const { assessPage, briefDisagreements, isCalendarDate, isoDate, redundantCodeCapabilities, STALE_AFTER_DAYS } = await import('../../lib/seo/page-provenance.js')
    const { CAPABILITY_ROWS } = await import('../../data/seo/capability-directory.js')
    const { deploymentEnabled, deploymentSource } = await import('../../lib/seo/deployment-switches.js')
    const { capabilities } = await import('../../data/capabilities.js')
    const { CODE_CAPABILITIES } = await import('../../data/seo/page-provenance.js')
    const { collectMarketingPages, currentCapabilityIndex, provenanceHousekeeping, readBriefFrontMatter } = await import('./page-provenance-inventory.mjs')

    const today = isCalendarDate(options.today) ? options.today : isoDate()
    const staleAfterDays = Number.isFinite(options.staleDays) && options.staleDays > 0 ? options.staleDays : STALE_AFTER_DAYS
    const [production, sitemap] = await Promise.all([readProductionFlags(options), readLiveSitemapPaths(options)])
    const flags = production.flags || {}
    const isEnabled = (name) => deploymentEnabled(name, flags)
    const switchSource = (name) => deploymentSource(name, flags)

    const pages = collectMarketingPages()
    const report = buildDriftReport({
      pages,
      index: currentCapabilityIndex(),
      manifestIds: capabilities.map((capability) => capability.id),
      isEnabled,
      switchSource,
      briefs: readBriefFrontMatter(),
      redundantCode: redundantCodeCapabilities({ manifest: capabilities, directoryRows: CAPABILITY_ROWS, codeCapabilities: CODE_CAPABILITIES }),
      housekeeping: provenanceHousekeeping(pages),
      livePaths: sitemap.paths,
      today,
      staleAfterDays,
      assessPage,
      briefDisagreements,
    })
    const meta = {
      generatedAt,
      today,
      staleAfterDays,
      flags: { source: production.source, error: production.error, version: flags.version || null },
      sitemap: { compared: Boolean(sitemap.paths), urls: sitemap.paths?.length ?? null, error: sitemap.error },
    }
    json = `${JSON.stringify({ ...meta, ...report }, null, 2)}\n`
    output = options.json ? json : `${renderMarkdown(report, meta)}\n`
  } catch (error) {
    const message = `The provenance drift report could not run: ${error?.stack || error}`
    json = `${JSON.stringify({ generatedAt, error: message }, null, 2)}\n`
    output = options.json ? json : `# Page provenance drift report\n\n${message}\n`
  }

  stdout.write(output)
  const writeTo = (path, text) => {
    try {
      // The step summary collects every step's output, so it is appended to.
      writeFileSync(path, text, { flag: path === process.env.GITHUB_STEP_SUMMARY ? 'a' : 'w' })
    } catch (error) {
      stdout.write(`\nCould not write ${path}: ${error.message}\n`)
    }
  }
  if (options.out) writeTo(options.out, output)
  if (options.jsonOut) writeTo(options.jsonOut, json)
  return { exitCode: 0, output }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main()
    .catch((error) => process.stdout.write(`The provenance drift report could not run: ${error?.stack || error}\n`))
    .finally(() => {
      process.exitCode = 0
    })
}
