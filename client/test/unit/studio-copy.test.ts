import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * The studio's wording where a number, a prefix or a missing value can make a
 * line wrong: «1 מתוך 1 טפסים», «כל 1 הטפסים», «0 מתוך 40», a badge that
 * says 3 for a check on one form, a hyphen that lets «ב-» end a line.
 */

const i18n = createI18n({ legacy: false, locale: 'he', fallbackLocale: 'he', warnHtmlMessage: false, messages: { he, en } })
const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => (plural === undefined
  ? i18n.global.t(key, params)
  : i18n.global.t(key, params, plural))

function leaves(node: unknown, prefix = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[prefix, node]]
  if (!node || typeof node !== 'object') return []
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => leaves(value, prefix ? `${prefix}.${key}` : key))
}

describe('studio counts', () => {
  it('says one form as one, in the run progress and the scopes', () => {
    i18n.global.locale.value = 'he'
    expect(t('studio.progress.counted', { done: 1, total: 1 }, 1)).toBe('1 מתוך טופס אחד')
    expect(t('studio.progress.counted', { done: 3, total: 5 }, 5)).toBe('3 מתוך 5 טפסים')
    expect(t('studio.export.scope_filtered', { count: 1 }, 1)).toBe('הטופס היחיד שמתאים לסינון')
    expect(t('studio.export.scope_all', { count: 12 }, 12)).toBe('כל 12 הטפסים בספרייה')
    expect(t('studio.ask.scope_filtered', { count: 1 }, 1)).toBe('על הטופס היחיד שמתאים לסינון')
    expect(t('studio.ask.scope_all', { count: 1 }, 1)).toBe('על הטופס היחיד בספרייה')
  })

  it('names the check before a run without a number it cannot know', () => {
    expect(he.studio.runs.status.previewing).not.toMatch(/\d/)
    expect(en.studio.runs.status.previewing).not.toMatch(/\d/)
  })

  it('has a line in words for nothing, where a count can be 0', () => {
    for (const key of ['dock.reach_none', 'sentence.equivalent_count_none', 'library.results_announcement_none', 'answer.plan_changes_none']) {
      const [group, name] = key.split('.')
      expect((he.studio as Record<string, Record<string, string>>)[group][name], key).not.toMatch(/\d|\{/)
    }
  })
})

describe('studio wording', () => {
  it('never shows a system file name to the person uploading', () => {
    expect(he.studio.upload.skipped_system).not.toMatch(/DS_Store|Thumbs|desktop\.ini/)
    expect(en.studio.upload.skipped_system).not.toMatch(/DS_Store|Thumbs|desktop\.ini/)
  })

  it('keeps a one-letter prefix with the word after it (a word joiner after «ב-», «ל-», «כ-»…)', () => {
    // The online-form headlines are joined in code (joinPrefix), as they are composed there
    const composedInCode = new Set(['online_form.headline_one', 'online_form.headline_many'])
    const loose = leaves(he.studio)
      .filter(([key]) => !composedInCode.has(key))
      .filter(([, text]) => /(^|[\s"(])[בכלמהוש][-־](?!\u2060)(?=[{A-Za-z0-9"])/.test(text))
      .map(([key]) => key)
    expect(loose).toEqual([])
  })

  it('says the header, the footer or both, as the file has them', () => {
    expect(he.studio.templates.correct.frame_kept).toContain('הכותרות העליונה והתחתונה')
    expect(he.studio.templates.correct.frame_kept_header).toContain('הכותרת העליונה')
    expect(he.studio.templates.correct.frame_kept_header).toContain('נשארת')
    expect(he.studio.templates.correct.frame_kept_footer).toContain('הכותרת התחתונה')
    expect(he.studio.templates.correct.frame_kept_footer).toContain('נשארת')
  })

  it('uses straight quotes and apostrophes in the English studio', () => {
    const curly = leaves(en.studio).filter(([, text]) => /[\u2018\u2019\u201c\u201d]/.test(text)).map(([key]) => key)
    expect(curly).toEqual([])
  })

  it('lists Latin words in a Hebrew line in Hebrew order (a right-to-left mark after the comma)', () => {
    // «PDF, Word» with only a comma between them is drawn as one left-to-right run («Word» on
    // the right); the mark puts «PDF» first, as «PDF נשאר PDF, DOCX…» in the ZIP note. Brackets
    // need none: a bracketed «(DOC או DOCX)» already follows the line's direction.
    const latinRun = /[A-Za-z]{2,}\s*[,;·]\s*[A-Za-z]{2,}/
    const reversed = leaves(he.studio)
      .filter(([, text]) => /[\u0590-\u05FF]/.test(text) && latinRun.test(text))
      .map(([key]) => key)
    expect(reversed).toEqual([])
  })

  it('joins a one-letter prefix straight to an opening quote: ב"X", never ב-"X"', () => {
    const hyphenated = leaves(he.studio)
      .filter(([, text]) => /(^|[\s(])[בכלמהוש][-־]\u2060?"/.test(text))
      .map(([key]) => key)
    expect(hyphenated).toEqual([])
  })

  it('promises the undo only once the change has run', () => {
    expect(he.studio.plan.launch.safety).not.toMatch(/בכל רגע/)
    expect(he.studio.plan.launch.safety).toMatch(/אחרי הסיום/)
  })

  it('calls a plan row\'s switch «לכלול», never «פעיל», «לכבות» or «להפעיל»', () => {
    for (const text of [he.studio.plan.launch.rules, he.studio.answer.plan_changes_none, he.studio.plan.rules_hint, he.studio.plan.launch.blocked.no_rules]) {
      expect(text).not.toMatch(/פעיל|לכבות|להפעיל/)
    }
  })

  it('says «מייל» in the studio, never «דואר אלקטרוני» or «דוא״ל»', () => {
    const formal = leaves(he.studio).filter(([, text]) => /דואר אלקטרוני|דוא״ל|דוא"ל/.test(text)).map(([key]) => key)
    expect(formal).toEqual([])
  })

  it('names the grade the retry counts («המקור נשמר»), not «ללא שינוי»', () => {
    for (const text of [he.studio.results.retry_failed, he.studio.results.retry_started, he.studio.results.retry_nothing]) {
      expect(text).toMatch(/המקור (שלו|שלהם) נשמר/)
      expect(text).not.toMatch(/שלא שונ/)
    }
  })

  it('never promises an undo «בכל רגע» after the change is applied', () => {
    expect(he.studio.results.library_applied).not.toMatch(/בכל רגע/)
    expect(t('studio.results.library_applied', { count: 40 }, 40)).toBe('השינוי הוחל על 40 טפסים. אם צריך, אפשר לבטל אותו.')
  })

  it('says one form as one on the answer\'s change button, and keeps «השינוי» whole when undo is declined', () => {
    i18n.global.locale.value = 'he'
    expect(t('studio.answer.change_these', {}, 1)).toBe('שינוי בטופס הזה…')
    expect(t('studio.answer.change_these', {}, 2)).toBe('שינוי בטפסים האלה…')
    expect(he.studio.results.undo_cancel).toBe('השארת השינוי')
  })

  it('ends every toast sentence with a period', () => {
    for (const text of [he.studio.answer.export_list_done, he.studio.document.remove_done, he.studio.document.rollback_done, he.studio.profile.saved, he.studio.plan.ambiguous.accepted, he.studio.templates.renamed, he.studio.templates.deleted]) {
      expect(text.trim().endsWith('.'), text).toBe(true)
    }
  })
})
