import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Batch fill (מילוי מרוכז) is the screen that creates a hundred real responses
 * at once, and a key that resolves in neither locale renders as the raw token
 * exactly where the owner is deciding whether to trust it. Walking the source
 * rather than listing keys by hand, so a surface added later is covered too.
 */
const ROOT = resolve(__dirname, '../..')

const SOURCE_ROOTS = [
  'pages/forms/[slug]/show/batch-fill.vue',
  'components/batch-fill',
  'composables/batch-fill',
  'lib/batch-fill',
  'components/open/forms/components/form-components/AiChatBatchFillCard.vue',
]

const SOURCE_EXTENSIONS = ['.vue', '.js', '.ts']

function collectFiles(entry: string): string[] {
  const absolute = join(ROOT, entry)
  if (statSync(absolute).isFile()) return [absolute]

  return readdirSync(absolute).flatMap((child) => {
    const childPath = join(absolute, child)
    if (statSync(childPath).isDirectory()) return collectFiles(join(entry, child))
    return SOURCE_EXTENSIONS.some(extension => child.endsWith(extension)) ? [childPath] : []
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

function stripComments(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

function leafPaths(tree: unknown, prefix = ''): string[] {
  if (!tree || typeof tree !== 'object') return [prefix]
  return Object.entries(tree as Record<string, unknown>).flatMap(([key, value]) => leafPaths(value, prefix ? `${prefix}.${key}` : key))
}

const files = SOURCE_ROOTS.flatMap(collectFiles)

const referencedKeys = [...new Set(
  files.flatMap(file => stripComments(readFileSync(file, 'utf8')).match(/(?:batch_fill|editor\.ai_chat\.batch_fill)\.[a-z0-9_.]+/g) || []),
)]
  // Built by interpolation, so the source carries a dangling prefix.
  .filter(key => !key.endsWith('.') && !key.endsWith('_'))
  .sort()

describe('batch fill i18n key coverage', () => {
  it('finds the batch fill source to scan', () => {
    expect(files.length).toBeGreaterThan(15)
    expect(referencedKeys.length).toBeGreaterThan(100)
  })

  it('resolves every referenced key in he.json and en.json', () => {
    const missingHe = referencedKeys.filter(key => typeof getByPath(he, key) !== 'string')
    const missingEn = referencedKeys.filter(key => typeof getByPath(en, key) !== 'string')

    expect(missingHe, `missing Hebrew keys: ${missingHe.join(', ')}`).toEqual([])
    expect(missingEn, `missing English keys: ${missingEn.join(', ')}`).toEqual([])
  })

  it('has the same keys in both languages', () => {
    for (const root of ['batch_fill', 'editor.ai_chat.batch_fill']) {
      const heKeys = leafPaths(getByPath(he, root), root).sort()
      const enKeys = leafPaths(getByPath(en, root), root).sort()
      expect(enKeys, root).toEqual(heKeys)
    }
  })

  it('names the tab and its actions with the product\'s own terms', () => {
    expect((he as any).forms.show.nav.batch_fill).toBe('מילוי מרוכז')
    expect((he as any).batch_fill.shared.title).toBe('ערכים לכל השורות')
    expect((he as any).editor.ai_chat.batch_fill.add).toBe('הוספה לרשימה')
    expect((he as any).editor.ai_chat.batch_fill.replace).toBe('החלפת הרשימה')
    // The copy toggle is quoted by its real name, "שליחת עותק מהטופס".
    expect((he as any).batch_fill.confirm.respondent_copy).toContain('שליחת עותק מהטופס')
  })
})
