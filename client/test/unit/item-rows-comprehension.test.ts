import { describe, expect, it } from 'vitest'
import he from '../../i18n/lang/he.json'

/**
 * The four moments a Hebrew-speaking business owner has to get through
 * unaided, and the words they have to get through them with.
 *
 * The owner this was built for runs a school's billing. She reads Hebrew, she
 * does not read English, and she has never heard of a field identifier, a
 * projection or an integration payload. Every one of these screens can be
 * technically correct and still leave her stuck, and a stuck owner does not
 * file a bug — she goes back to filling the form three times, or she leaves.
 *
 * These assert the copy exists and stays in her vocabulary. They are cheap and
 * they are the only automated defence the wording has.
 */
const read = (path: string): string => path
  .split('.')
  .reduce<any>((node, key) => (node === undefined || node === null ? undefined : node[key]), he)

/** Words that mean something to us and nothing to her. */
const JARGON = [
  'payload',
  'projection',
  'webhook',
  'API',
  'JSON',
  'schema',
  'DTO',
  'idempot',
  'מזהה שדה',
  'סכימה',
  'אינדקס'
]

describe('a Hebrew business owner can get through this unaided', () => {
  describe('creating the group', () => {
    const paths = [
      'editor.field_options.repeater.title',
      'editor.field_options.repeater.starter_prompt',
      'editor.field_options.repeater.limits_title',
      'forms.repeaterInput.add'
    ]

    it.each(paths)('%s is written and in Hebrew', (path) => {
      const value = read(path)
      expect(typeof value, path).toBe('string')
      expect(value.trim().length, path).toBeGreaterThan(0)
      expect(/[\u0590-\u05FF]/.test(value), path).toBe(true)
    })
  })

  describe('finding one row per item', () => {
    const paths = [
      'integrations.google_sheets.row_mode_label',
      'integrations.google_sheets.row_mode_items',
      'integrations.google_sheets.row_mode_items_help',
      'integrations.google_sheets.row_no_group_description',
      'editor.export.rows_items'
    ]

    it.each(paths)('%s is written and in Hebrew', (path) => {
      const value = read(path)
      expect(typeof value, path).toBe('string')
      expect(/[\u0590-\u05FF]/.test(value), path).toBe(true)
    })

    /**
     * An owner with no item list must be told what to add, not shown a choice
     * that silently does nothing. Naming the block is the whole of the help.
     */
    it('tells an owner with no item list which block to add', () => {
      expect(read('integrations.google_sheets.row_no_group_description')).toContain('רשימת פריטים')
    })
  })

  describe('understanding what repeats in every row', () => {
    it('warns that shared answers repeat, before a column is summed twice', () => {
      const notice = read('integrations.google_sheets.row_items_notice_repeat')
      expect(notice).toContain('חוזר')
      // Says what goes wrong, not merely that something repeats.
      expect(notice.length).toBeGreaterThan(40)
    })

    it('explains file reuse without promising a Drive upload from Sheets', () => {
      const notice = read('integrations.google_sheets.row_items_notice_once')
      expect(notice).toContain('הקובץ שייך לתגובה כולה')
      expect(notice).toContain('לא מועלה שוב')
      expect(notice).toContain('דורשת חיבור Google Drive נפרד')
      expect(notice).not.toContain('נשמר ב-Drive פעם אחת')
    })

    it('distinguishes the fixed destination and row structure from editable column presentation', () => {
      const notice = read('integrations.google_sheets.row_items_notice_locked')
      expect(notice).toContain('היעד, מבנה השורות והרשימה שנבחרה קבועים')
      expect(notice).toContain('אפשר לשנות בהמשך את כותרות העמודות ואת הצגת העמודות הטכניות')
      expect(notice).toContain('בלי לכתוב מחדש ערכים שנשלחו')
    })
  })

  describe('finding the correction path', () => {
    /**
     * Rows already in Google are never rewritten. An owner who has just found
     * a mistake needs the next step in the same breath, or she will start
     * editing the sheet by hand and lose the reconciliation.
     */
    it('names the export as the way to get corrected data', () => {
      const fix = read('integrations.google_sheets.row_items_notice_fix')
      expect(fix).toMatch(/ייצוא|אקסל/)
    })

    it('says plainly that later edits do not rewrite rows already written', () => {
      expect(read('integrations.google_sheets.row_items_notice_first')).toContain('עריכה')
    })

    it('explains that pausing does not unlock the saved destination', () => {
      const help = read('integrations.google_sheets.locked_help')
      expect(help).toContain('אי אפשר להחליף את הקובץ או הלשונית')
      expect(help).toContain('גם כשהחיבור מושהה')
    })

    it('provides a separate, draft-preserving new connection path without deleting the current connection', () => {
      const help = read('integrations.google_sheets.new_connection_help')
      const action = read('integrations.google_sheets.new_connection_action')
      const activeConnection = read('integrations.google_sheets.new_connection_pause_help')
      expect(help).toContain('חיבור חדש')
      expect(help).toContain('לשונית דפדפן נפרדת')
      expect(help).toContain('בלי לשנות את החיבור הזה')
      expect(help).toContain('לאבד את ההגדרות הפתוחות')
      expect(action).toContain('הוספת חיבור')
      expect(activeConnection).toContain('השהו')
      expect(activeConnection).toContain('לפני הפעלת החדש')
      expect([help, action, activeConnection].join(' ')).not.toContain('מחקו את האינטגרציה')
    })

    it('does not require deleting a working connection to change its row mode', () => {
      const help = read('integrations.google_sheets.locked_row_hint_description')
      expect(help).toContain('צרו חיבור נוסף')
      expect(help).toContain('השהו')
      expect(help).not.toContain('מחקו את האינטגרציה')
    })
  })

  it('says none of it in our vocabulary', () => {
    const surfaces = [
      'editor.field_options.repeater',
      'forms.repeaterInput',
      'integrations.google_sheets',
      'editor.export'
    ]

    const offenders: string[] = []

    const walk = (node: unknown, path: string) => {
      if (typeof node === 'string') {
        JARGON.filter(term => node.toLowerCase().includes(term.toLowerCase()))
          .forEach(term => offenders.push(`${path}: ${term}`))
        return
      }

      if (node && typeof node === 'object') {
        Object.entries(node).forEach(([key, value]) => walk(value, `${path}.${key}`))
      }
    }

    surfaces.forEach(surface => walk(read(surface), surface))

    // "JSON" on the export screen is the name of a file format she is choosing
    // between, printed beside Excel and CSV. That is a thing in the world, not
    // a word from our side of it.
    const formatNames = offenders.filter(offender => offender.startsWith('editor.export.') && offender.endsWith(': JSON'))

    expect(offenders.filter(offender => !formatNames.includes(offender))).toEqual([])
  })
})
