import { describe, expect, it } from 'vitest'
import { renderMentionFallbacks } from '~/composables/components/useParseMention'

/**
 * What a mention in a text block shows before answers can be read into it: on
 * the server, and in the render that hydrates the server's HTML. The span's own
 * text is the field name, written for the editor, and must never reach a
 * respondent or a crawler.
 */
const mention = (attributes: string, name = 'סך הניקוד') => `<span ${attributes}>${name}</span>`

describe('renderMentionFallbacks', () => {
  it("shows a mention's fallback in place of the field name", () => {
    const content = `<p>הניקוד שלך: ${mention('mention="true" mention-field-id="total" mention-field-name="סך הניקוד" mention-fallback="טרם חושב" class="mention-item"')}</p>`

    expect(renderMentionFallbacks(content)).toBe(
      '<p>הניקוד שלך: <span mention="true" mention-field-id="total" mention-field-name="סך הניקוד" mention-fallback="טרם חושב" class="mention-item">טרם חושב</span></p>',
    )
  })

  it('leaves a mention with no fallback empty', () => {
    const content = `<p>שהיתם אצלנו ${mention('mention="true" mention-field-id="total" mention-fallback="" contenteditable="false"')}</p>`

    expect(renderMentionFallbacks(content)).toBe(
      '<p>שהיתם אצלנו <span mention="true" mention-field-id="total" mention-fallback="" contenteditable="false"></span></p>',
    )
    expect(renderMentionFallbacks(`<p>${mention('mention="" mention-field-id="total"')}</p>`))
      .toBe('<p><span mention="" mention-field-id="total"></span></p>')
  })

  it('writes the fallback as text, decoding the attribute and escaping it again', () => {
    const content = mention('mention-field-id="a" mention-fallback="&lt;img src=x onerror=alert(1)&gt; &quot;כן&quot; &amp;lt; &#39;x&#x27;"')

    expect(renderMentionFallbacks(content)).toBe(
      '<span mention-field-id="a" mention-fallback="&lt;img src=x onerror=alert(1)&gt; &quot;כן&quot; &amp;lt; &#39;x&#x27;">&lt;img src=x onerror=alert(1)&gt; "כן" &amp;lt; \'x\'</span>',
    )
  })

  it('escapes markup an attribute carried unescaped', () => {
    expect(renderMentionFallbacks(mention('mention-field-id="a" mention-fallback="<b>bold</b>"')))
      .toBe('<span mention-field-id="a" mention-fallback="<b>bold</b>">&lt;b&gt;bold&lt;/b&gt;</span>')
  })

  it('reads attributes in any order and quoting', () => {
    expect(renderMentionFallbacks(mention("mention-fallback='—' class=mention-item mention-field-id=total")))
      .toBe("<span mention-fallback='—' class=mention-item mention-field-id=total>—</span>")
    expect(renderMentionFallbacks(mention('MENTION-FALLBACK="x"\n  mention-field-id="total"')))
      .toBe('<span MENTION-FALLBACK="x"\n  mention-field-id="total">x</span>')
  })

  it('is not thrown by a > inside an attribute value', () => {
    const content = mention('mention-field-name="א > ב" mention-field-id="ab" mention-fallback="אין"', 'א > ב')

    expect(renderMentionFallbacks(content)).toBe('<span mention-field-name="א > ב" mention-field-id="ab" mention-fallback="אין">אין</span>')
  })

  it('takes the fallback from the attribute itself, not from text inside another value', () => {
    const content = mention(`title='mention-fallback="decoy"' mention-field-id="total" mention-fallback="real"`)

    expect(renderMentionFallbacks(content)).toBe(
      `<span title='mention-fallback="decoy"' mention-field-id="total" mention-fallback="real">real</span>`,
    )
  })

  it('touches only mention spans, including one inside styled text', () => {
    const content = '<p><span style="color: red">אדום <span mention="true" mention-field-id="total" mention-fallback="0">סך הניקוד</span></span> <span class="x">רגיל</span></p>'

    expect(renderMentionFallbacks(content)).toBe(
      '<p><span style="color: red">אדום <span mention="true" mention-field-id="total" mention-fallback="0">0</span></span> <span class="x">רגיל</span></p>',
    )
  })

  it('does not mistake a look-alike attribute for a mention', () => {
    const content = '<span data-mention-field-id="total">שם</span><span title=" mention-field-id=total">שם</span>'

    expect(renderMentionFallbacks(content)).toBe(content)
  })

  it('handles every mention in the content', () => {
    const content = `${mention('mention-field-id="a" mention-fallback="1"', 'א')} ו־${mention('mention-field-id="b"', 'ב')}`

    expect(renderMentionFallbacks(content)).toBe('<span mention-field-id="a" mention-fallback="1">1</span> ו־<span mention-field-id="b"></span>')
  })

  it('returns content without mentions, and non-strings, untouched', () => {
    expect(renderMentionFallbacks('<p>שלום</p>')).toBe('<p>שלום</p>')
    expect(renderMentionFallbacks('')).toBe('')
    expect(renderMentionFallbacks(null as unknown as string)).toBe(null)
    expect(renderMentionFallbacks(undefined as unknown as string)).toBe(undefined)
  })
})
