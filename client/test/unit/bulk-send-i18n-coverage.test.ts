import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Bulk send is the screen that puts a contract in front of five hundred people
 * at once, and a key that resolves in neither locale renders as the raw token.
 * `bulk_send.import.mapping_title` on the screen where somebody is about to
 * send five hundred contracts is not a cosmetic defect — it is the moment they
 * decide the feature is unfinished and go back to sending them one at a time.
 *
 * Walking the source rather than listing keys by hand, so a surface added
 * later is covered without anyone remembering to come back here.
 */
const ROOT = resolve(__dirname, '../..')

const SOURCE_ROOTS = [
  'pages/bulk-send.vue',
  'components/bulk-send',
  'lib/bulk-send',
]

const SOURCE_EXTENSIONS = ['.vue', '.js', '.ts']

function collectFiles(entry: string): string[] {
  const absolute = join(ROOT, entry)
  const stats = statSync(absolute)

  if (stats.isFile()) return [absolute]

  return readdirSync(absolute).flatMap((child) => {
    const childPath = join(absolute, child)
    if (statSync(childPath).isDirectory()) return collectFiles(join(entry, child))
    return SOURCE_EXTENSIONS.some((extension) => child.endsWith(extension)) ? [childPath] : []
  })
}

function getByPath(tree: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, segment) => {
    if (acc && typeof acc === 'object' && segment in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[segment]
    }
    return undefined
  }, tree)
}

/**
 * Comments quote keys legitimately — explaining why one exists is half of why
 * the comments in this area are worth reading — and a key that appears only in
 * prose is not something the screen renders.
 */
function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

const files = SOURCE_ROOTS.flatMap(collectFiles)

// A TourOffer gets a prefix, not a key: it renders `<prefix>.title`, `.body`,
// `.start` and `.later` (components/onboarding/TourOffer.vue).
const TOUR_OFFER_PREFIX = /i18n-prefix="(bulk_send\.[a-z0-9_.]+)"/g
const TOUR_OFFER_KEYS = ['title', 'body', 'start', 'later']

const referencedKeys = [...new Set(
  files.flatMap((file) => {
    const source = stripComments(readFileSync(file, 'utf8'))
    const offerKeys = [...source.matchAll(TOUR_OFFER_PREFIX)]
      .flatMap(([, prefix]) => TOUR_OFFER_KEYS.map(key => `${prefix}.${key}`))

    return [...(source.replace(TOUR_OFFER_PREFIX, ' ').match(/bulk_send\.[a-z0-9_.]+/g) || []), ...offerKeys]
  }),
)]
  // Built by interpolation, so the source carries a dangling prefix rather
  // than a key anything can resolve.
  .filter(key => !key.endsWith('.') && !key.endsWith('_'))
  .sort()

describe('bulk send i18n key coverage', () => {
  it('does not describe the shared fill-and-sign wizard as signature-only', () => {
    expect(he.bulk_send.subtitle).not.toContain('אותו מסמך לחתימה')
    expect(he.bulk_send.step_form.subtitle).not.toContain('יקבלו לחתימה')
    expect(en.bulk_send.subtitle).not.toContain('document for signature')
    expect(en.bulk_send.step_form.subtitle).not.toContain('get for signature')
  })

  it('finds the bulk send source to scan', () => {
    expect(files.length).toBeGreaterThan(5)
    expect(referencedKeys.length).toBeGreaterThan(50)
  })

  it('resolves every referenced key in he.json', () => {
    const missing = referencedKeys.filter(key => typeof getByPath(he, key) !== 'string')

    expect(missing, `missing Hebrew keys: ${missing.join(', ')}`).toEqual([])
  })

  it('resolves every referenced key in en.json', () => {
    // Formy's interface is Hebrew, but the English file is what a translator
    // works from. A key that exists in one locale only is how a screen ends up
    // half-translated.
    const missing = referencedKeys.filter(key => typeof getByPath(en, key) !== 'string')

    expect(missing, `missing English keys: ${missing.join(', ')}`).toEqual([])
  })

  it('describes the per-recipient value columns in both languages', () => {
    // Named explicitly because this is the answer to a question that went four
    // paid support messages without one: how do I send each client their own
    // package and their own price from a single batch.
    for (const key of ['mapping_title', 'mapping_ignored', 'mapping_hint']) {
      expect(typeof getByPath(he, `bulk_send.import.${key}`)).toBe('string')
      expect(typeof getByPath(en, `bulk_send.import.${key}`)).toBe('string')
    }
  })
})
