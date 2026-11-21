import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'

/**
 * Counts in the batch fill tab read as Hebrew at one, not "מוצגות 1 מתוך 4".
 *
 * Every pluralised message renders its singular branch for one without a bare
 * "1" (it spells "אחת" / "אחד" or names the thing), and a message that counts
 * without being pluralised has to be on the list below, phrased so any number
 * reads correctly ("נוצרו: 1").
 */
type Tree = { [key: string]: string | Tree }

function leaves(tree: Tree, prefix: string): Array<[string, string]> {
  return Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string'
    ? [[`${prefix}.${key}`, value] as [string, string]]
    : leaves(value, `${prefix}.${key}`)))
}

const messages = [
  ...leaves((he as unknown as Tree).batch_fill as Tree, 'batch_fill'),
  ...leaves(((he as unknown as Tree).editor as Tree).ai_chat as Tree, 'editor.ai_chat').filter(([key]) => key.startsWith('editor.ai_chat.batch_fill.')),
]
const COUNTED = /\{(count|created|shown|failed)\}/
const NUMBER_AGNOSTIC = new Set([
  'batch_fill.bar.done_with_failures',
  'batch_fill.strip.partial',
  'batch_fill.confirm.sms_credits',
])

const { t } = createI18n({ legacy: false, locale: 'he', messages: { he } }).global
const named = { count: 1, created: 1, shown: 1, failed: 2, total: 7, max: 9, remaining: 5, time: '10:00', form: 'טופס', rows: '3', current: 2 }

describe('batch fill counts in Hebrew', () => {
  it('spells out one in every pluralised count', () => {
    const plural = messages.filter(([, text]) => text.includes('|') && COUNTED.test(text))
    expect(plural.length).toBeGreaterThan(20)
    for (const [key] of plural) {
      const one = t(key, named, 1)
      expect(one, key).not.toMatch(/(^|\D)1(\D|$)/)
    }
  })

  it('says one row of four as Hebrew does', () => {
    expect(t('batch_fill.toolbar.showing', { shown: 1, total: 4 }, 1)).toBe('מוצגת שורה אחת מתוך 4')
    expect(t('batch_fill.toolbar.showing', { shown: 3, total: 4 }, 3)).toBe('מוצגות 3 מתוך 4')
    expect(t('batch_fill.toolbar.select_shown', { count: 1 }, 1)).toBe('סימון השורה המוצגת')
    expect(t('batch_fill.bar.running', { created: 1, total: 4 }, 1)).toBe('נוצרה תגובה אחת מתוך 4')
    expect(t('batch_fill.bar.paused.other', { created: 1, total: 4 }, 1)).toMatch(/^נוצרה תגובה אחת מתוך 4\./)
  })

  it('keeps any count that is not pluralised phrased for every number', () => {
    const plain = messages
      .filter(([, text]) => !text.includes('|') && COUNTED.test(text))
      .map(([key]) => key)
    expect(plain.sort()).toEqual([...NUMBER_AGNOSTIC].sort())
  })
})
