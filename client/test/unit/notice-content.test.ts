import { describe, expect, it } from 'vitest'
import { noticeContentToHtml } from '~/lib/forms/notice-content'

/**
 * Formy — the bulk notice the dashboard sends to the API.
 *
 * The dialog takes plain text because the people who need this feature are
 * updating hundreds of forms at once, not writing markup. What matters here is
 * that the conversion is faithful in both directions: the paragraphs a user
 * intended survive, and nothing they typed becomes markup they did not intend.
 */

describe('turning a typed notice into prose markup', () => {
  it('wraps a single line in a paragraph', () => {
    expect(noticeContentToHtml('פנו אלינו בוואטסאפ')).toBe('<p>פנו אלינו בוואטסאפ</p>')
  })

  it('starts a new paragraph on a blank line', () => {
    expect(noticeContentToHtml('שורה ראשונה\n\nשורה שנייה'))
      .toBe('<p>שורה ראשונה</p><p>שורה שנייה</p>')
  })

  it('keeps a single newline as a line break inside one paragraph', () => {
    expect(noticeContentToHtml('וואטסאפ\n03-1234567'))
      .toBe('<p>וואטסאפ<br>03-1234567</p>')
  })

  it('treats several blank lines as one break', () => {
    expect(noticeContentToHtml('א\n\n\n\nב')).toBe('<p>א</p><p>ב</p>')
  })

  it('drops surrounding whitespace rather than baking it into the form', () => {
    expect(noticeContentToHtml('   hello   ')).toBe('<p>hello</p>')
  })

  it('gives nothing back for nothing typed', () => {
    expect(noticeContentToHtml('')).toBe('')
    expect(noticeContentToHtml('   \n\n  ')).toBe('')
  })

  it('survives a value that is not text at all', () => {
    expect(noticeContentToHtml(null)).toBe('')
    expect(noticeContentToHtml(undefined)).toBe('')
  })

  // The notice is rendered as markup by every form that receives it, so what a
  // user types has to arrive as the characters they typed. A phone number
  // written "<03> 1234567" must not silently eat the rest of the line.
  it('escapes markup the user typed instead of running it', () => {
    expect(noticeContentToHtml('<b>דחוף</b>'))
      .toBe('<p>&lt;b&gt;דחוף&lt;/b&gt;</p>')
  })

  it('escapes a script tag rather than embedding it in 600 forms', () => {
    const html = noticeContentToHtml('<script>alert(1)</script>')

    expect(html).not.toContain('<script')
    expect(html).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')
  })

  it('escapes an ampersand once, not twice', () => {
    expect(noticeContentToHtml('Tom & Jerry')).toBe('<p>Tom &amp; Jerry</p>')
  })

  it('does not double-escape an entity the user typed literally', () => {
    // `&amp;` typed by hand is an ampersand followed by letters, and must read
    // back that way rather than turning into `&amp;amp;` on the form.
    expect(noticeContentToHtml('&amp;')).toBe('<p>&amp;amp;</p>')
  })
})
