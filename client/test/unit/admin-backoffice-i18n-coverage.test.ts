import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The hand-maintained key list in `admin-backoffice-i18n.test.ts` only catches
 * regressions on keys somebody remembered to add. This walks the admin console
 * source instead and asserts that every `admin.backoffice.*` key it references
 * resolves in *both* locales, so a new surface cannot ship rendering raw tokens.
 */
const ROOT = resolve(__dirname, '../..')

const SOURCE_ROOTS = [
  'pages/admin.vue',
  'pages/admin',
  'components/backoffice',
  'composables/useBackofficeCommandPalette.js',
  'composables/useBackofficeShortcuts.js',
  'composables/useBackofficeTablePrefs.js',
  'composables/useBackofficeExport.js',
  'lib/backoffice',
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

const files = SOURCE_ROOTS.flatMap(collectFiles)

/**
 * Comments are stripped first. Documentation legitimately quotes keys — the
 * whole point of the `translateEnum` helper is explained by naming the key it
 * stops leaking — and a key that only appears in prose is not a reference the
 * console can render.
 */
function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    // Line comments, but not the `//` inside a URL.
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

const referencedKeys = [...new Set(
  files.flatMap((file) => stripComments(readFileSync(file, 'utf8')).match(/admin\.backoffice\.[a-z0-9_.]+/g) || []),
)]
  // Keys built by interpolation (`...channels.${key}`) leave a dangling prefix
  // in the source; the concrete variants are covered by their own assertions.
  .filter((key) => !key.endsWith('.') && !key.endsWith('_'))
  .sort()

describe('admin backoffice i18n key coverage', () => {
  it('finds admin console source to scan', () => {
    expect(files.length).toBeGreaterThan(10)
    expect(referencedKeys.length).toBeGreaterThan(100)
  })

  it('resolves every referenced key in he.json', () => {
    const missing = referencedKeys.filter((key) => typeof getByPath(he, key) !== 'string')
    expect(missing, `missing Hebrew keys: ${missing.join(', ')}`).toEqual([])
  })

  it('resolves every referenced key in en.json', () => {
    const missing = referencedKeys.filter((key) => typeof getByPath(en, key) !== 'string')
    expect(missing, `missing English keys: ${missing.join(', ')}`).toEqual([])
  })

  it('keeps he/en parity across every backoffice section', () => {
    const heSections = getByPath(he, 'admin.backoffice') as Record<string, unknown>
    const enSections = getByPath(en, 'admin.backoffice') as Record<string, unknown>

    expect(Object.keys(heSections).sort()).toEqual(Object.keys(enSections).sort())

    for (const section of Object.keys(heSections)) {
      const heEntry = heSections[section]
      const enEntry = enSections[section]
      if (typeof heEntry !== 'object' || heEntry === null) continue

      expect(
        Object.keys(heEntry as Record<string, unknown>).sort(),
        `admin.backoffice.${section} differs between locales`,
      ).toEqual(Object.keys(enEntry as Record<string, unknown>).sort())
    }
  })

  it('escapes literal @ in every backoffice message so nuxt build does not abort', () => {
    const offenders: string[] = []

    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') {
        if (/(^|[^{'])@/.test(node)) offenders.push(path)
        return
      }
      if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
          walk(value, `${path}.${key}`)
        }
      }
    }

    walk(getByPath(he, 'admin.backoffice'), 'he.admin.backoffice')
    walk(getByPath(en, 'admin.backoffice'), 'en.admin.backoffice')

    expect(offenders, `unescaped @ in: ${offenders.join(', ')}`).toEqual([])
  })
})
