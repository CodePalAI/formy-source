// The sections of a template page's description, as the page cuts it for the
// figures inside its text (docs/seo/images/README.md, "Figures inside
// template pages").
import { describe, expect, it } from 'vitest'
import {
  decodeHtmlText,
  descriptionHeadings,
  descriptionSections,
  descriptionTextBlocks,
  descriptionWithFigures,
  htmlText,
} from '../../lib/templates/template-description-sections.js'

const HTML = [
  '<p>פתיח לפני הפרק הראשון.</p>',
  '<h2 id="what">מה זה טופס 501</h2>',
  '<p>טופס 501 הוא <strong>תביעה</strong> של מעסיק.</p>',
  '<ul><li>פריט ראשון</li><li>פריט שני</li></ul>',
  '<h2 id="formy">מה התבנית ב-Formy עושה, ומה&nbsp;לא</h2>',
  '<p>התבנית אוספת אותם בטופס אחד.<br>שורה שנייה.</p>',
  '<div><h2>כותרת בתוך div</h2><p>לא פרק משלה.</p></div>',
  '<p>כל תביעה מגיעה כתגובה נפרדת.</p>',
  '<h2 id="source">מקור רשמי</h2>',
  '<p>טופס 501 &amp; הנחיותיו.</p>',
].join('')

describe('the sections of a template page\'s description', () => {
  it('are its top-level <h2>s, each with the words of the elements after it', () => {
    expect(descriptionHeadings(HTML)).toEqual(['מה זה טופס 501', 'מה התבנית ב-Formy עושה, ומה לא', 'מקור רשמי'])
    expect(descriptionSections(HTML)[1]).toEqual({
      heading: 'מה התבנית ב-Formy עושה, ומה לא',
      blocks: ['התבנית אוספת אותם בטופס אחד. שורה שנייה.', 'כותרת בתוך div לא פרק משלה.', 'כל תביעה מגיעה כתגובה נפרדת.'],
    })
    expect(descriptionHeadings('<p>בלי פרקים</p>')).toEqual([])
    expect(descriptionHeadings(null)).toEqual([])
  })

  it('read as the reader sees them: inline tags join words, blocks part them, references decode', () => {
    expect(htmlText('<p>טופס <a href="/x">501</a></p><p>שני</p>')).toBe('טופס 501 שני')
    expect(decodeHtmlText('&amp;&lt;&#1488;&#x5D1;&unknown;')).toBe('&<אב&unknown;')
    expect(descriptionTextBlocks(HTML)).toContain('טופס 501 הוא תביעה של מעסיק.')
    expect(descriptionTextBlocks(HTML)).toContain('פריט ראשון')
    expect(descriptionTextBlocks(HTML)).toContain('טופס 501 & הנחיותיו.')
  })
})

describe('the description cut where its figures show', () => {
  const SECTION = 'מה התבנית ב-Formy עושה, ומה לא'

  it('cuts at the end of each figure\'s section, and joins back to the description whole', () => {
    const pieces = descriptionWithFigures(HTML, [{ id: 'a', section: SECTION }, { id: 'b', section: 'מה זה טופס 501' }])!
    expect(pieces.map(piece => piece.figures.map(figure => figure.id))).toEqual([['b'], ['a'], []])
    expect(pieces[0].html.endsWith('</ul>')).toBe(true)
    expect(pieces[1].html.endsWith('<p>כל תביעה מגיעה כתגובה נפרדת.</p>')).toBe(true)
    expect(pieces[2].html.startsWith('<h2 id="source">')).toBe(true)
    expect(pieces.map(piece => piece.html).join('')).toBe(HTML)
  })

  it('cuts just past the element whose words hold a figure\'s after, keeping the order figures are given in', () => {
    const pieces = descriptionWithFigures(HTML, [
      { id: 'a', section: SECTION, after: 'התבנית אוספת אותם' },
      { id: 'b', section: SECTION, after: 'כל תביעה מגיעה' },
      { id: 'c', section: SECTION, after: 'כל תביעה מגיעה' },
    ])!
    expect(pieces.map(piece => piece.figures.map(figure => figure.id))).toEqual([['a'], ['b', 'c'], []])
    expect(pieces[0].html.endsWith('<p>התבנית אוספת אותם בטופס אחד.<br>שורה שנייה.</p>')).toBe(true)
    expect(pieces[1].html).toBe('<div><h2>כותרת בתוך div</h2><p>לא פרק משלה.</p></div><p>כל תביעה מגיעה כתגובה נפרדת.</p>')
    expect(pieces[2].html.startsWith('<h2 id="source">')).toBe(true)
    expect(pieces.map(piece => piece.html).join('')).toBe(HTML)
  })

  it('falls back to the section\'s end when no element holds the after', () => {
    const pieces = descriptionWithFigures(HTML, [{ id: 'a', section: SECTION, after: 'משפט שאינו בפרק' }])!
    expect(pieces[0].html.endsWith('<p>כל תביעה מגיעה כתגובה נפרדת.</p>')).toBe(true)
  })

  it('leaves the description whole when no figure names one of its sections', () => {
    expect(descriptionWithFigures(HTML, [{ id: 'a', section: 'אין פרק כזה' }])).toBeNull()
    expect(descriptionWithFigures(HTML, [])).toBeNull()
    expect(descriptionWithFigures('', [{ id: 'a', section: SECTION }])).toBeNull()
    // The last section's figures end the description: no empty piece follows.
    const pieces = descriptionWithFigures(HTML, [{ id: 'a', section: 'מקור רשמי' }])!
    expect(pieces).toHaveLength(1)
    expect(pieces[0].html).toBe(HTML)
  })
})
