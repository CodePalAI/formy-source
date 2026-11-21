import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'

import { capabilities, citableDocs, INTERNAL_DOCS, PUBLIC_DOCS, PUBLIC_DOC_FILES } from '~/data/capabilities.js'
import {
  buildCapabilityManifest,
  isInternalDoc,
  readPlanFeatures,
  readPlanLimits,
  resolveKnowledgeText,
} from '../../scripts/build-capability-manifest.mjs'

/*
 * The manifest is the assistant's answer to "where is that in the interface?",
 * and the reason it exists is that the previous answer to that question was
 * whatever the model happened to believe. A customer asked it four times in one
 * paid conversation and was misdirected four times, while the setting sat in
 * front of them the whole while.
 *
 * A file of location claims solves that exactly once. What keeps it solved is
 * this test: rename a translation key, move a component, delete a docs page,
 * and the build stops — instead of the manifest going quietly out of date and
 * the assistant resuming its confident misdirection with our blessing.
 */

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const manifestPath = resolve(repoRoot, 'api/resources/data/capability-manifest.json')

const locales = Object.fromEntries(
  ['he', 'en'].map(locale => [
    locale,
    JSON.parse(readFileSync(resolve(clientRoot, `i18n/lang/${locale}.json`), 'utf8')),
  ]),
)

const routeSource = readdirSync(resolve(repoRoot, 'api/routes'))
  .filter(name => name.endsWith('.php'))
  .map(name => readFileSync(join(repoRoot, 'api/routes', name), 'utf8'))
  .join('\n')

const plans = readFileSync(resolve(repoRoot, 'api/config/plans.php'), 'utf8')

const fileContains = (file: string, text: string) =>
  existsSync(resolve(repoRoot, file)) && readFileSync(resolve(repoRoot, file), 'utf8').includes(text)

const build = (only: unknown[] | null = null) =>
  buildCapabilityManifest({
    only,
    locales,
    routeSource,
    fileExists: file => existsSync(resolve(repoRoot, file)),
    docsExists: slug =>
      ['.mdx', '.md'].some(extension => existsSync(resolve(repoRoot, 'docs', `${slug}${extension}`))),
    fileContains,
    planFeatures: readPlanFeatures(plans),
    planLimits: readPlanLimits(plans),
  })

describe('capability manifest', () => {
  it('describes only things that still exist', () => {
    // The failure message is the whole value of this test, so it is the thing
    // asserted on: whoever broke it should not have to read the assertion to
    // find out which key or file went away.
    expect(build().problems).toEqual([])
  })

  it('matches the committed manifest — re-run `node scripts/build-capability-manifest.mjs` if this fails', () => {
    const committed = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const { entries, corpus } = build()
    expect(committed).toEqual({ capabilities: entries, citableDocs: corpus })
  })

  it('answers every question the incident asked', () => {
    // Not a style check. These are the four things the customer could not get
    // an answer to, in the words they used. If a refactor drops the capability
    // that answers one of them, the manifest is no longer sufficient for the
    // case it was built for, and this says so.
    const asked = [
      'איפה מוצאים את מזהה השדה',
      'איך בונים קישור עם ערכים ממולאים מראש',
      'איך הלקוח יראה את הערך אבל לא יוכל לערוך אותו',
      'איך שולחים לכל לקוח ערכים שונים',
    ]

    const everyAsk = capabilities.flatMap(capability => capability.asks?.he ?? [])

    for (const question of asked) {
      expect(everyAsk, `nothing in the manifest answers: ${question}`).toContain(question)
    }
  })

  it('gives every capability a home a customer can be sent to', () => {
    // A docs page, or the knowledge the assistant answers from: the docs are
    // not published, so for most of the product the screen the knowledge
    // names is the only home a customer can actually reach.
    for (const capability of capabilities) {
      expect(capability.docs || capability.knowledge, `${capability.id} has neither a docs page nor knowledge`).toBeTruthy()
      expect(capability.summary.he, `${capability.id} has no Hebrew summary`).toBeTruthy()
      expect(
        (capability.asks?.he ?? []).length,
        `${capability.id} has no Hebrew phrasings, so it cannot be found by someone asking in Hebrew`,
      ).toBeGreaterThan(0)
    }
  })

  it('keeps capability ids unique and stable-looking', () => {
    const ids = capabilities.map(capability => capability.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/)
  })
})

describe('citable corpus', () => {
  it('never lets an internal page become citable', () => {
    // The rule that matters most, so it is asserted directly rather than only
    // through the build. `docs/` holds SEO audits, competitor analysis and
    // decision logs, several of them in Hebrew; a corpus assembled by scanning
    // the directory would have answered a customer's question about prefill
    // with our own positioning against a competitor.
    for (const slug of build().corpus) {
      expect(isInternalDoc(slug), `${slug} is internal and must not be citable`).toBe(false)
    }
  })

  it('keeps seo/ unreachable no matter what is added to it', () => {
    const seoPages = readdirSync(resolve(repoRoot, 'docs/seo'), { withFileTypes: true })
      .map(entry => `seo/${entry.name.replace(/\.mdx?$/, '')}`)

    expect(seoPages.length).toBeGreaterThan(0)
    for (const slug of seoPages) {
      expect(isInternalDoc(slug), `${slug} must never be citable`).toBe(true)
    }
  })

  it('rejects an internal page even when someone allowlists it by hand', () => {
    // Belt and braces are only worth having if the braces are tested. This is
    // the careless-addition case: a real slug, added in good faith, that the
    // build must refuse rather than ship.
    for (const prefix of INTERNAL_DOCS) {
      expect(isInternalDoc(`${prefix}anything-at-all`)).toBe(true)
    }
  })

  it('leaves no page in docs/ unclassified', () => {
    // The two lists above answer "is this secret?" for everything that exists
    // today. This answers it for everything that does not exist yet.
    //
    // Right now an unclassified directory is harmless, because only named pages
    // are citable. That stops being true the moment anything retrieves over
    // this tree, and the material sitting here is not neutral: competitor
    // analysis, SEO strategy, an unreleased payment integration, and notes on
    // the upstream project this is forked from — much of it in Hebrew, all of
    // it phrased confidently. An unclassified directory is therefore a leak
    // waiting for a feature, and the feature is planned.
    //
    // Failing here costs whoever adds a directory one decision. Not failing
    // here costs someone a year from now an audit of 142 pages.
    const entries = readdirSync(resolve(repoRoot, 'docs'), { withFileTypes: true })

    const classify = (name: string, all: string[]) =>
      all.some(known => known.replace(/\/$/, '') === name)

    const unclassifiedDirs = entries
      .filter(entry => entry.isDirectory() && entry.name !== 'images')
      .map(entry => entry.name)
      .filter(name => !classify(name, INTERNAL_DOCS) && !classify(name, PUBLIC_DOCS))

    expect(
      unclassifiedDirs,
      'add each of these to INTERNAL_DOCS (never citable) or PUBLIC_DOCS (written for customers) in client/data/capabilities.js',
    ).toEqual([])

    const unclassifiedFiles = entries
      .filter(entry => entry.isFile() && /\.mdx?$/.test(entry.name))
      .map(entry => entry.name.replace(/\.mdx?$/, ''))
      .filter(slug => !isInternalDoc(slug) && !PUBLIC_DOC_FILES.includes(slug))

    expect(
      unclassifiedFiles,
      'add each of these to INTERNAL_DOC_FILES or PUBLIC_DOC_FILES in client/data/capabilities.js',
    ).toEqual([])
  })

  it('keeps the upstream fork notes and internal billing docs out of reach', () => {
    // Both were unclassified until this was written, and both are the exact
    // material a customer must never be handed: the first names the OpnForm
    // commits Formy tracks, the second describes a checkout that is not
    // switched on yet and is gated behind a single reviewer credential.
    expect(isInternalDoc('upstream/opnform-8a78231-migration')).toBe(true)
    expect(isInternalDoc('billing/anything-at-all')).toBe(true)
  })

  it('still lets a genuine customer guide through', () => {
    // The deny list has to discriminate, not just deny. These two sit beside
    // internal files — one is a workspace-admin guide, the other its own
    // engineering runbook — and only the runbook is secret.
    expect(isInternalDoc('morning-integration-admin-guide-he')).toBe(false)
    expect(isInternalDoc('morning-integration-runbook')).toBe(true)
  })

  it('never carries a docs link a customer could open', () => {
    // `docs/` is not published. There is no deploy workflow for it,
    // docs.formy.co.il does not resolve, and formy.co.il/docs/... answers 404.
    // A slug is a path into this repository and nothing more.
    //
    // The manifest exists to be read by an assistant, and an assistant given a
    // slug will prefix a host onto it and offer the result as help. This
    // codebase has already shipped two sets of URLs that answered 404 — the
    // published API reference, and the signing endpoint written into the
    // prompt. This is the guard against the third.
    const serialised = JSON.stringify(build())

    const links = serialised.match(/https?:\/\/[^"\s]*docs[^"\s]*/g) ?? []

    expect(links, 'the docs are not published, so nothing may link to them').toEqual([])
  })

  it('only allowlists pages that exist', () => {
    for (const slug of citableDocs) {
      const exists = ['.mdx', '.md'].some(extension =>
        existsSync(resolve(repoRoot, 'docs', `${slug}${extension}`)),
      )
      expect(exists, `allowlisted page ${slug} does not exist`).toBe(true)
    }
  })
})

describe('knowledge the assistant answers from', () => {
  const resolveWith = (text: string) => {
    const problems: string[] = []
    const result = resolveKnowledgeText(text, { locales, fileContains, where: (problem: string) => problems.push(problem) })
    return { ...result, problems }
  }

  it('quotes a label token as the Hebrew the owner sees', () => {
    const { text, problems } = resolveWith('Open {label:editor.settings_button}, then {label:editor.settings_modal.submission}.')
    expect(problems).toEqual([])
    expect(text).toBe(`Open "${locales.he.editor.settings_button}", then "${locales.he.editor.settings_modal.submission}".`)
  })

  it('checks a hard-coded label against the file that renders it', () => {
    const good = resolveWith('Paste it into {ui:client/components/open/integrations/MakeIntegration.vue|כתובת ה-Webhook מ-Make}.')
    expect(good.problems).toEqual([])
    expect(good.ui).toEqual([{ label: 'כתובת ה-Webhook מ-Make', file: 'client/components/open/integrations/MakeIntegration.vue' }])

    const moved = resolveWith('Paste it into {ui:client/components/open/integrations/MakeIntegration.vue|כפתור שלא קיים}.')
    expect(moved.problems.join(' ')).toContain('is not rendered by')
  })

  it('refuses a label typed by hand, a key that does not resolve, and any address', () => {
    expect(resolveWith('Press "שמירה" at the bottom.').problems.join(' ')).toContain('quotes Hebrew by hand')
    expect(resolveWith('Press {label:editor.no_such_key}.').problems.join(' ')).toContain('does not resolve')
    expect(resolveWith('See https://formy.co.il/help for more.').problems.join(' ')).toContain('web address')
  })

  it('refuses a gate on a plan feature, limit or switch that does not exist', () => {
    const entry = {
      id: 'gate-check',
      area: 'test',
      summary: { en: 'x', he: 'x' },
      asks: { he: ['x'], en: [] },
      knowledge: 'Works.',
      gates: [
        { feature: 'no_such_feature', closed: 'No.' },
        { limit: 'no_such_limit', closed: 'No.' },
        { deployment: 'no_such_switch', closed: 'No.' },
      ],
    }
    const problems = build([entry]).problems.join('\n')
    expect(problems).toContain('"no_such_feature" is not a plan feature')
    expect(problems).toContain('"no_such_limit" is not a plan limit')
    expect(problems).toContain('"no_such_switch" is not in DEPLOYMENT_SWITCHES')
  })

  it('writes every entry with knowledge in its resolved form, and keeps every entry discoverable', () => {
    const { entries } = build()
    const withKnowledge = entries.filter(entry => entry.knowledge)

    expect(withKnowledge.length).toBeGreaterThan(40)
    for (const entry of withKnowledge) {
      expect(entry.knowledge, entry.id).not.toMatch(/[{}]/)
      expect((entry.asks.he ?? []).length, `${entry.id} cannot be found by someone asking in Hebrew`).toBeGreaterThan(2)
      expect(entry.summary.en.split(/(?<=[.!?])\s/)[0].length, `${entry.id} has a long index line`).toBeLessThanOrEqual(200)
    }
  })
})
