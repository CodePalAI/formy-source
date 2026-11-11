import { describe, it, expect } from 'vitest'

import blocksTypes from '../../data/blocks_types.json'
import fieldSearchAliases from '../../data/blocks_search_aliases.json'
import { createFieldSearcher, normalizeSearchText, getFieldAliases } from '../../lib/forms/field-search.js'

const blocks = Object.values(blocksTypes)
const searcher = createFieldSearcher(blocks)
const search = (term: string) => searcher.search(term).map((block: any) => block.name)

describe('field palette search', () => {
  it('returns every block when the query is empty', () => {
    expect(search('')).toHaveLength(blocks.length)
    expect(search('   ')).toHaveLength(blocks.length)
  })

  it('still matches the visible Hebrew title first', () => {
    expect(search('תאריך')[0]).toBe('date')
    expect(search('חתימה')[0]).toBe('signature')
    expect(search('תשלום')[0]).toBe('payment')
  })

  it('matches related Hebrew words through aliases', () => {
    // The reported case: "שעה" should surface the date field.
    expect(search('שעה')).toContain('date')
    expect(search('זמן')).toContain('date')
    expect(search('יומן')).toContain('date')
    expect(search('לינק')).toContain('url')
    expect(search('נייד')).toContain('phone_number')
    expect(search('מייל')).toContain('email')
    expect(search('העלאה')).toContain('files')
    expect(search('כרטיס אשראי')).toContain('payment')
    expect(search('שלב')).toContain('nf-page-break')
  })

  it('matches English aliases too', () => {
    expect(search('time')).toContain('date')
    expect(search('upload')).toContain('files')
    expect(search('dropdown')).toContain('select')
    expect(search('stripe')).toContain('payment')
    expect(search('cv')).toContain('files')
  })

  it('is tolerant of gershayim, final letters and punctuation', () => {
    expect(search('דואל')).toContain('email')
    expect(search('דוא"ל')).toContain('email')
    expect(search('ת.ז')).toContain('number')
    expect(search('e-mail')).toContain('email')
  })

  it('tolerates typos through fuzzy fallback', () => {
    expect(search('חתימא')).toContain('signature')
    expect(search('signture')).toContain('signature')
  })

  it('narrows results when more words are typed (AND semantics)', () => {
    const results = search('בחירה מרובה')
    expect(results[0]).toBe('multi_select')
    expect(results).not.toContain('date')
  })

  it('returns nothing for a query that matches no field', () => {
    expect(search('זזזזזזזז')).toEqual([])
  })

  it('normalises Hebrew text predictably', () => {
    expect(normalizeSearchText('דוא"ל')).toBe('דואל')
    expect(normalizeSearchText('  טֶלֶפוֹן  ')).toBe('טלפונ')
    expect(normalizeSearchText('סוֹף')).toBe('סופ')
    expect(normalizeSearchText(null)).toBe('')
  })

  /*
    A customer with a four-page form asked us how to tell the system where a
    page should end. The block that does exactly that was in the palette the
    whole time. He was thinking in print terms — "end of page", "A4", "cut" —
    and none of those reached it.
  */
  it('finds the page break from print vocabulary, not just wizard vocabulary', () => {
    expect(search('סוף עמוד')).toContain('nf-page-break')
    expect(search('עמוד חדש')).toContain('nf-page-break')
    expect(search('דף')).toContain('nf-page-break')
    expect(search('חיתוך')).toContain('nf-page-break')
    expect(search('הדפסה')).toContain('nf-page-break')
    expect(search('a4')).toContain('nf-page-break')
    expect(search('pdf')).toContain('nf-page-break')
    expect(search('print')).toContain('nf-page-break')
    expect(search('new page')).toContain('nf-page-break')
  })

  it('explains the page break in the palette, since its name does not', () => {
    // Every other layout block is named for what it is (טקסט, מפריד, תמונה).
    // "מעבר עמוד" names a mechanism, so it is the one that carries a
    // description — see AddFormBlock.vue, which renders `description` when set.
    expect(blocksTypes['nf-page-break'].description).toBeTruthy()
    expect(blocksTypes['nf-page-break'].description).toContain('עמוד חדש')
  })

  /*
    A customer asked whether a respondent could upload a photo or take a
    selfie, and whether a respondent could add a row per child. Both blocks
    were in the palette. She looked for photos and did not recognise them
    behind "קובץ", and "רשימת פריטים" did not say who adds the rows.
  */
  describe('photo upload and respondent-added rows', () => {
    it('finds the file block from photo and camera words', () => {
      for (const term of ['סלפי', 'מצלמה', 'צילום עצמי', 'תמונות', 'תמונת פספורט', 'selfie', 'camera']) {
        expect(search(term)[0], term).toBe('files')
      }
    })

    it('finds the item list from the rows a respondent adds', () => {
      for (const term of ['ילדים', 'הוספת שורות', 'בני משפחה', 'שורה נוספת', 'עוד שורה']) {
        expect(search(term)[0], term).toBe('repeater')
      }
    })

    it('leaves the shared words where they were', () => {
      // "טבלה" is an alias of both; the grid question still leads.
      expect(search('טבלה').slice(0, 2)).toEqual(['matrix', 'repeater'])
      // The image layout block is titled "תמונה"; a title hit outranks an alias.
      expect(search('תמונה')[0]).toBe('nf-image')
      expect(search('תמונה')).toContain('files')
    })

    it('says in the palette what the respondent can do', () => {
      expect(blocksTypes.files.description).toContain('תמונה')
      expect(blocksTypes.files.description).toContain('סלפי')
      expect(blocksTypes.repeater.description).toContain('שורות')
      expect(blocksTypes.repeater.description).toContain('המשיבים')
    })

    it('keeps palette descriptions to one plain line', () => {
      for (const block of blocks as Array<{ name: string, description?: string }>) {
        if (!block.description) continue
        expect(block.description, block.name).not.toMatch(/[\u00AB\u00BB\n]/)
        expect(block.description.length, block.name).toBeLessThanOrEqual(80)
      }
    })
  })

  /*
    An owner building a signature form asked whether she could add her own
    declaration for the signer to agree to. The layout block "טקסט" does that,
    and the signature goes after it. She used "טקסט עשיר" instead, which reads
    like formatted text you write but is an answer the respondent types, and
    no search word for a declaration reached either block.
  */
  describe('static text versus a long answer', () => {
    it('finds the text block from declaration words', () => {
      for (const term of [
        'הצהרה', 'נוסח', 'טקסט קבוע', 'קטע כתוב', 'תנאים', 'הסבר למשיבים',
        'declaration', 'disclaimer', 'statement', 'static text',
      ]) {
        expect(search(term)[0], term).toBe('nf-text')
      }
    })

    it('finds only the text block for a declaration or fixed text', () => {
      // No input field is listed above it in the palette for these.
      for (const term of ['הצהרה', 'טקסט קבוע', 'קטע כתוב', 'static text', 'declaration']) {
        expect(search(term), term).toEqual(['nf-text'])
      }
    })

    it('still finds the long answer from long answer words', () => {
      for (const term of ['תשובה ארוכה', 'טקסט ארוך', 'long text', 'textarea']) {
        expect(search(term)[0], term).toBe('rich_text')
      }
    })

    it('ranks the shared words on purpose, and lists both blocks', () => {
      // "פסקה" is what Google Forms calls its long answer question, so the
      // long answer leads; the text block follows.
      expect(search('פסקה').slice(0, 2)).toEqual(['rich_text', 'nf-text'])
      expect(search('paragraph').slice(0, 2)).toEqual(['rich_text', 'nf-text'])
      // "תיאור" is the long answer's default field name, a title-level hit.
      expect(search('תיאור').slice(0, 2)).toEqual(['rich_text', 'nf-text'])
      // "טקסט" is the text block's exact title, which outranks the two inputs
      // whose titles only contain it.
      expect(search('טקסט').slice(0, 3)).toEqual(['nf-text', 'rich_text', 'text'])
    })

    it('keeps the formula field first for "נוסחה"', () => {
      // "נוסח" (wording) is a prefix of "נוסחה" (formula).
      expect(search('נוסחה')[0]).toBe('computed')
    })

    it('finds the consent checkbox from the line that goes beside it', () => {
      expect(search('קראתי ואני מאשר')).toEqual(['checkbox'])
      expect(search('אני מאשר')[0]).toBe('checkbox')
      expect(search('תנאי שימוש')[0]).toBe('checkbox')
    })

    it('says in the palette who writes in each block', () => {
      expect(blocksTypes['nf-text'].description).toContain('אתם כותבים')
      expect(blocksTypes['nf-text'].description).toContain('הצהרה')
      expect(blocksTypes.rich_text.description).toContain('המשיבים כותבים')
      expect(blocksTypes.rich_text.description).toContain('תשובה ארוכה')
    })
  })

  it('keeps the alias table in sync with the block definitions', () => {
    const blockNames = new Set(Object.keys(blocksTypes))
    for (const name of Object.keys(fieldSearchAliases)) {
      expect(blockNames.has(name), `alias entry "${name}" has no block type`).toBe(true)
    }
    for (const name of blockNames) {
      expect(getFieldAliases(name).length, `block "${name}" has no search aliases`).toBeGreaterThan(0)
    }
  })
})
