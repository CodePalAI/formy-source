#!/usr/bin/env node
/**
 * Resolves `data/capabilities.js` into the manifest the API serves to the
 * assistant, and refuses to write one that contains a claim it could not check.
 *
 * The point of the exercise is the refusal. A document telling someone which
 * menu to open is only as good as the last time a human reread it, and nobody
 * rereads documentation when they rename a translation key. So the manifest
 * does not store the menu name; it stores the key, resolves it here, and stops
 * the build if it no longer resolves. Documentation that cannot go stale
 * quietly is a different kind of object from documentation that can.
 *
 * Every location claim is checked:
 *   - each i18n key resolves to a non-empty string in *both* he and en
 *   - each referenced component or page file exists under `client/`
 *   - each `api` value is a route name registered in `api/routes`
 *   - each `docs` value is a page that exists under `docs/`
 *   - each `see` value is another capability in this file
 *   - each `knowledge` label token resolves, each hard-coded label is still in
 *     the file it names, no Hebrew is quoted by hand and no address is written
 *   - each gate names a real plan feature or limit, or a known deployment switch
 *
 * Usage: node scripts/build-capability-manifest.mjs [--check] [--module <file>]
 *   --check verifies the committed manifest is current without writing.
 *   --module checks the entries of one knowledge file alone, without writing.
 *
 * The committed output is verified by test/unit/capability-manifest.test.ts.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { capabilities, citableDocs, DEPLOYMENT_SWITCHES, INTERNAL_DOCS, INTERNAL_DOC_FILES } from '../data/capabilities.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(clientRoot, '..')
const outputPath = resolve(repoRoot, 'api/resources/data/capability-manifest.json')

const LOCALES = ['he', 'en']

const readLocale = (locale) =>
  JSON.parse(readFileSync(resolve(clientRoot, `i18n/lang/${locale}.json`), 'utf8'))

/** Walks a dotted i18n path, returning undefined rather than throwing. */
const lookup = (tree, path) =>
  path.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), tree)

/**
 * The plan features `api/config/plans.php` declares, read from its source.
 *
 * A gate naming a feature that is not there would be resolved by the API as
 * "no opinion" and fail open — an owner on Free told about a paid screen.
 */
export const readPlanFeatures = (source) =>
  new Set([...source.matchAll(/'([a-z_]+)'\s*=>\s*(?:true|false)\b/g)].map((match) => match[1]))

/** The numeric limits each tier's `limits` block declares, read the same way. */
export const readPlanLimits = (source) =>
  new Set([...source.matchAll(/'limits'\s*=>\s*\[([\s\S]*?)\n\s*\],/g)]
    .flatMap((block) => [...block[1].matchAll(/^\s*'([a-z_]+)'\s*=>/gm)].map((match) => match[1])))

const TOKEN = /\{(label|ui):([^{}]+)\}/g
const HEBREW = /[\u0590-\u05FF]/
// A quoted string typed by hand. Straight and curly quotes alike: the claim
// test on the API reads straight ones, and a curly one is the same claim.
const HAND_QUOTED = /["\u201C\u201D][^"\u201C\u201D]*[\u0590-\u05FF][^"\u201C\u201D]*["\u201C\u201D]/
const ADDRESS = /https?:\/\/|www\.|formy\.co\.il/i

/**
 * Resolve one knowledge text: every label token becomes the quoted Hebrew the
 * owner sees, and anything that could not be checked is a problem.
 *
 * Returns the resolved text and the hard-coded labels it quotes, so the API's
 * own claim test can re-read those files rather than trusting this script.
 */
export const resolveKnowledgeText = (text, { locales, fileContains, where }) => {
  if (typeof text !== 'string' || text.trim() === '') {
    where('knowledge text must be a non-empty string')
    return { text: '', ui: [] }
  }

  const untokened = text.replace(TOKEN, '')
  if (HAND_QUOTED.test(untokened)) {
    where(`knowledge quotes Hebrew by hand — use a {label:…} or {ui:…} token: ${untokened.match(HAND_QUOTED)[0]}`)
  }
  if (ADDRESS.test(untokened)) {
    where('knowledge contains a web address; name the screen instead')
  }

  const ui = []
  const resolved = text.replace(TOKEN, (token, kind, body) => {
    if (kind === 'label') {
      const key = body.trim()
      const he = lookup(locales.he, key)
      const en = lookup(locales.en, key)
      if (typeof he !== 'string' || he.trim() === '' || typeof en !== 'string' || en.trim() === '') {
        where(`knowledge label "${key}" does not resolve in both he.json and en.json`)
        return token
      }
      if (he.includes('"') || /\{[a-z_]+\}/i.test(he)) {
        where(`knowledge label "${key}" carries quotes or a placeholder and cannot be quoted as it renders`)
        return token
      }
      return `"${he.trim()}"`
    }

    const separator = body.indexOf('|')
    const file = separator < 0 ? '' : body.slice(0, separator).trim()
    const label = separator < 0 ? '' : body.slice(separator + 1).trim()
    if (!file || !label || !HEBREW.test(label) || label.includes('"')) {
      where(`knowledge token {ui:${body}} must be {ui:path|Hebrew label}`)
      return token
    }
    if (!fileContains(file, label)) {
      where(`knowledge label "${label}" is not rendered by ${file}`)
      return token
    }
    ui.push({ label, file })
    return `"${label}"`
  })

  // A brace left over is a token that did not resolve or a placeholder the
  // prompt would try to fill; either way it would reach the model as noise.
  if (/[{}]/.test(resolved)) {
    where('knowledge has a brace left after resolving its tokens')
  }

  return { text: resolved.trim(), ui }
}

/** Every `.php` under `api/routes`, read once so route names can be matched. */
const readRouteSource = () => {
  const dir = resolve(repoRoot, 'api/routes')
  return readdirSync(dir)
    .filter((name) => name.endsWith('.php'))
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n')
}

/**
 * Mintlify pages are referenced without an extension and may be either.
 * Resolving both here keeps a capability entry from having to know which.
 */
const docsPageExists = (slug) =>
  ['.mdx', '.md'].some((extension) => existsSync(resolve(repoRoot, 'docs', `${slug}${extension}`)))

export const isInternalDoc = (slug) =>
  INTERNAL_DOCS.some((prefix) => slug.startsWith(prefix)) || INTERNAL_DOC_FILES.includes(slug)

export const buildCapabilityManifest = ({ locales, routeSource, fileExists, docsExists, fileContains, planFeatures, planLimits, only = null }) => {
  const problems = []
  const known = new Set(capabilities.map((capability) => capability.id))
  // `--module` checks one knowledge file on its own, so a mistake in a file
  // being written elsewhere cannot hide or cause a problem in this one.
  for (const capability of only ?? []) known.add(capability.id)
  const checked = only ?? capabilities
  const ids = checked.map((capability) => capability.id)
  for (const id of new Set(ids.filter((id, index) => ids.indexOf(id) !== index))) {
    problems.push(`${id}: the id is used more than once`)
  }
  const deployments = new Set(DEPLOYMENT_SWITCHES)

  const entries = checked.map((capability) => {
    const where = (detail) => problems.push(`${capability.id}: ${detail}`)

    if (!capability.summary?.he || !capability.summary?.en) {
      where('summary must be written in both Hebrew and English')
    }

    const labels = {}
    for (const key of capability.location?.labelKeys ?? []) {
      const resolved = {}
      for (const locale of LOCALES) {
        const value = lookup(locales[locale], key)
        if (typeof value !== 'string' || value.trim() === '') {
          where(`i18n key "${key}" does not resolve to a string in ${locale}.json`)
          continue
        }
        resolved[locale] = value
      }
      if (Object.keys(resolved).length === LOCALES.length) labels[key] = resolved
    }

    for (const file of capability.location?.files ?? []) {
      if (!fileExists(file)) where(`file "${file}" does not exist`)
    }

    if (capability.api && !routeSource.includes(`'${capability.api}'`)) {
      where(`route name "${capability.api}" is not registered in api/routes`)
    }

    if (capability.docs && !docsExists(capability.docs)) {
      where(`docs page "${capability.docs}" does not exist under docs/`)
    }

    if (capability.docs && isInternalDoc(capability.docs)) {
      where(`docs page "${capability.docs}" is internal and must not be cited to a customer`)
    }

    for (const related of capability.see ?? []) {
      if (!known.has(related)) where(`see references unknown capability "${related}"`)
    }

    const ui = []
    const resolve = (text) => {
      const result = resolveKnowledgeText(text, { locales, fileContains, where })
      ui.push(...result.ui)
      return result.text
    }
    const condition = (gate, field) => {
      const kinds = ['feature', 'deployment', 'limit'].filter((kind) => typeof gate?.[kind] === 'string')
      if (kinds.length !== 1) {
        where(`each ${field} entry names exactly one feature, deployment or limit`)
      }
      if (typeof gate?.feature === 'string' && planFeatures && !planFeatures.has(gate.feature)) {
        where(`${field} feature "${gate.feature}" is not a plan feature in api/config/plans.php`)
      }
      if (typeof gate?.limit === 'string' && planLimits && !planLimits.has(gate.limit)) {
        where(`${field} limit "${gate.limit}" is not a plan limit in api/config/plans.php`)
      }
      if (typeof gate?.deployment === 'string' && !deployments.has(gate.deployment)) {
        where(`${field} deployment "${gate.deployment}" is not in DEPLOYMENT_SWITCHES`)
      }
      return {
        feature: typeof gate?.feature === 'string' ? gate.feature : null,
        deployment: typeof gate?.deployment === 'string' ? gate.deployment : null,
        limit: typeof gate?.limit === 'string' ? gate.limit : null,
      }
    }

    const knowledge = capability.knowledge === undefined ? null : resolve(capability.knowledge)
    if (knowledge === null && ((capability.gates ?? []).length || (capability.extras ?? []).length)) {
      where('gates and extras need knowledge to qualify')
    }
    const gates = (capability.gates ?? []).map((gate) => ({ ...condition(gate, 'gates'), closed: resolve(gate.closed) }))
    const extras = (capability.extras ?? []).map((extra) => ({
      ...condition(extra, 'extras'),
      open: extra.open === undefined ? null : resolve(extra.open),
      closed: extra.closed === undefined ? null : resolve(extra.closed),
    }))

    const keywords = { he: capability.keywords?.he ?? [], en: capability.keywords?.en ?? [] }
    for (const word of [...keywords.he, ...keywords.en]) {
      if (typeof word !== 'string' || word.trim() === '') where('keywords must be non-empty strings')
    }

    return {
      id: capability.id,
      area: capability.area,
      summary: capability.summary,
      asks: capability.asks ?? { he: [], en: [] },
      keywords,
      labels,
      knowledge,
      gates,
      extras,
      // Hard-coded labels the knowledge quotes, with the file that renders
      // each, so the API's claim test can check them for itself.
      ui: [...new Map(ui.map((entry) => [`${entry.file}|${entry.label}`, entry])).values()],
      docs: capability.docs ?? null,
      api: capability.api ?? null,
      see: capability.see ?? [],
    }
  })

  // The pages the assistant may cite: every page a capability points at, plus
  // the explicitly named extras. Built as a union of things someone chose,
  // never as "the directory minus exclusions" — a corpus defined by subtraction
  // grows every time a file is added, and the file added is not always one we
  // would have chosen to hand a customer.
  const corpus = [...new Set([...entries.map((entry) => entry.docs).filter(Boolean), ...citableDocs])].sort()

  for (const slug of corpus) {
    if (!docsExists(slug)) problems.push(`corpus: docs page "${slug}" does not exist under docs/`)
    if (isInternalDoc(slug)) problems.push(`corpus: docs page "${slug}" is internal and must not be citable`)
  }

  return { entries, corpus, problems }
}

const render = ({ entries, corpus }) =>
  `${JSON.stringify({ capabilities: entries, citableDocs: corpus }, null, 2)}\n`

const main = async () => {
  const locales = Object.fromEntries(LOCALES.map((locale) => [locale, readLocale(locale)]))
  const sources = new Map()
  const source = (file) => {
    if (!sources.has(file)) {
      const path = resolve(repoRoot, file)
      sources.set(file, existsSync(path) ? readFileSync(path, 'utf8') : null)
    }
    return sources.get(file)
  }

  const plans = readFileSync(resolve(repoRoot, 'api/config/plans.php'), 'utf8')

  const moduleArg = process.argv.indexOf('--module')
  let only = null
  if (moduleArg >= 0) {
    const file = process.argv[moduleArg + 1]
    const loaded = await import(resolve(clientRoot, file))
    only = Object.values(loaded).find((value) => Array.isArray(value)) ?? []
  }

  const { entries, corpus, problems } = buildCapabilityManifest({
    only,
    locales,
    routeSource: readRouteSource(),
    fileExists: (file) => existsSync(resolve(repoRoot, file)),
    docsExists: docsPageExists,
    fileContains: (file, text) => source(file)?.includes(text) === true,
    planFeatures: readPlanFeatures(plans),
    planLimits: readPlanLimits(plans),
  })

  if (problems.length > 0) {
    console.error('The capability manifest describes things that are no longer there:\n')
    for (const problem of problems) console.error(`  - ${problem}`)
    console.error(
      '\nEither the product moved and data/capabilities.js needs updating, or the entry is wrong.',
    )
    console.error('Leaving it stale would let the assistant send someone to a menu that is not there.')
    process.exit(1)
  }

  if (only !== null) {
    console.log(`${entries.length} capabilities in the module check cleanly (nothing written).`)
    return
  }

  const rendered = render({ entries, corpus })

  if (process.argv.includes('--check')) {
    const committed = existsSync(outputPath) ? readFileSync(outputPath, 'utf8') : ''
    if (committed !== rendered) {
      console.error('api/resources/data/capability-manifest.json is out of date.')
      console.error('Run: node scripts/build-capability-manifest.mjs')
      process.exit(1)
    }
    console.log(`Capability manifest is current (${entries.length} capabilities, ${corpus.length} citable pages).`)
    return
  }

  mkdirSync(dirname(outputPath), { recursive: true })
  writeFileSync(outputPath, rendered)
  console.log(`Wrote ${entries.length} capabilities and ${corpus.length} citable pages to ${outputPath}`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main()
}
