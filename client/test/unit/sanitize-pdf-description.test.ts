import { describe, it, expect } from 'vitest'
import { sanitizePdfDescription } from '../../lib/forms/pdf/sanitizeDescription.js'
import fixture from '../fixtures/ai-rich-text.json'

/**
 * sanitizePdfDescription — Quill-friendly HTML sanitizer for the PDF header
 * description. Allows safe formatting tags, strips anything executable, and
 * dedupes a leading heading that repeats the form title.
 */

describe('sanitizePdfDescription', () => {
  it('returns empty string for null/undefined/empty input', () => {
    expect(sanitizePdfDescription(null)).toBe('')
    expect(sanitizePdfDescription(undefined)).toBe('')
    expect(sanitizePdfDescription('')).toBe('')
  })

  it('keeps allowed formatting tags', () => {
    const out = sanitizePdfDescription('<p>hello <strong>world</strong></p>')
    expect(out).toBe('<p>hello <strong>world</strong></p>')
  })

  it('keeps AI-generated tables intact in the printable form', () => {
    expect(sanitizePdfDescription(fixture.html)).toBe(fixture.html.replaceAll('<br />', '<br>'))
  })

  it('keeps table structure while stripping executable and layout attributes', () => {
    const html = sanitizePdfDescription('<table onclick="alert(1)"><tr><th style="color:red">Item</th><td onmouseover="alert(1)">Lamp</td></tr></table>')
    expect(html).toBe('<table><tr><th>Item</th><td>Lamp</td></tr></table>')
  })

  it('preserves escaped HTML in Markdown code samples as visible text', () => {
    const html = '<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>'
    expect(sanitizePdfDescription(html)).toBe(html)
  })

  it('strips <script> blocks including their content', () => {
    const out = sanitizePdfDescription('<p>safe</p><script>alert(1)</script>')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('alert(1)')
    expect(out).toContain('<p>safe</p>')
  })

  it('strips style/iframe/object/embed/link/meta blocks', () => {
    expect(sanitizePdfDescription('<style>body{}</style>x')).toBe('x')
    expect(sanitizePdfDescription('<iframe src="x"></iframe>x')).toBe('x')
    expect(sanitizePdfDescription('<object data="x"></object>x')).toBe('x')
  })

  it('removes inline event handlers', () => {
    const out = sanitizePdfDescription('<p onclick="alert(1)">hi</p>')
    expect(out).toBe('<p>hi</p>')
    expect(out).not.toContain('onclick')
  })

  it('drops javascript: URLs on anchors', () => {
    // eslint-disable-next-line no-script-url
    const out = sanitizePdfDescription('<a href="javascript:alert(1)">x</a>')
    expect(out).not.toContain('javascript:')
    expect(out).toContain('<a>x</a>')
  })

  it('keeps safe href and auto-adds rel/target on external links', () => {
    const out = sanitizePdfDescription('<a href="https://example.com">x</a>')
    expect(out).toContain('href="https://example.com"')
    expect(out).toContain('rel="noopener noreferrer"')
    expect(out).toContain('target="_blank"')
  })

  it('strips disallowed tags but keeps inner text', () => {
    const out = sanitizePdfDescription('<p>hi <span>there</span> <marquee>nope</marquee></p>')
    expect(out).toBe('<p>hi <span>there</span> nope</p>')
  })

  it('strips HTML comments', () => {
    expect(sanitizePdfDescription('<!-- secret --><p>x</p>')).toBe('<p>x</p>')
  })

  it('drops a leading <h1> that duplicates the form title', () => {
    const out = sanitizePdfDescription(
      '<h1>טופס יצירת קשר</h1><p>מלאו את הטופס.</p>',
      { title: 'טופס יצירת קשר' },
    )
    expect(out).toBe('<p>מלאו את הטופס.</p>')
  })

  it('keeps a leading heading that does NOT duplicate the title', () => {
    const out = sanitizePdfDescription(
      '<h1>Welcome</h1><p>Body.</p>',
      { title: 'Different Title' },
    )
    expect(out).toContain('<h1>Welcome</h1>')
  })

  it('collapses empty Quill paragraphs', () => {
    expect(sanitizePdfDescription('<p><br></p><p>x</p><p><br></p>')).toBe('<p>x</p>')
    expect(sanitizePdfDescription('<p>&nbsp;</p>')).toBe('')
  })

  it('decodes one level of escaped html before sanitizing', () => {
    const out = sanitizePdfDescription('&lt;h1&gt;Title&lt;/h1&gt;&lt;p&gt;Body&lt;/p&gt;')
    expect(out).toContain('<h1>Title</h1>')
    expect(out).toContain('<p>Body</p>')
  })
})

/**
 * The output may hold markup only from the allowlist, emitted by the
 * sanitizer itself. Each input below is crafted so that a sanitizer which
 * removes pieces and does not read the result again would leave live markup.
 */
describe('sanitizePdfDescription output contract', () => {
  const MARKER = 'onerror=document.body.prepend(String.fromCharCode(88))'
  const ALLOWED = new Set([
    'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'span', 'div',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'hr', 'pre', 'code',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  ])

  /** Every `<` in the output opens or closes an allowed element with only allowed attributes. */
  const expectOnlyAllowedMarkup = (out: string) => {
    const tags = out.match(/<[^>]*>?/g) || []
    for (const tag of tags) {
      const match = tag.match(/^<(\/?)([a-z0-9]+)((?: (?:href|title|target|rel)="[^"<>]*")*)>$/)
      expect(match, tag).not.toBeNull()
      expect(ALLOWED.has(match![2]), tag).toBe(true)
      if (match![3]) expect(match![2], tag).toBe('a')
    }
    expect(out).not.toMatch(/<(?:img|iframe|script|svg|object|embed|style|link|meta|base|form|input|video|audio|source)\b/i)
    const withoutValues = out.replace(/="[^"]*"/g, '')
    expect(withoutValues).not.toMatch(/<[^>]*\son[a-z]+/i)
  }

  const payloads = [
    `&lt;&lt;x&gt;img src=x ${MARKER}&gt;`,
    `<p>hi</p><<x>img src=x ${MARKER}>`,
    `&lt;img src=x ${MARKER} `,
    '&lt;&lt;x&gt;iframe src=/etc/os-release&gt;',
    `<<x><y>img src=x ${MARKER}>`,
    `<scr<x>ipt>document.body.prepend(String.fromCharCode(88))</scr<x>ipt>`,
    `<p>a</p>&lt;<x>img src=x ${MARKER}&gt;`,
    `&lt;<x>img src=x ${MARKER}>`,
    `<p>x</p><scr<script>x</script>ipt>alert(1)</script>`,
    `<sty<style></style>le>body{background:url(/etc/os-release)}</style>`,
    `<p>x</p><img src=x ${MARKER}`,
    `<p title="a>b"><img src=x ${MARKER}></p>`,
    `<a href="java&#115;cript:alert(1)">x</a><a href="javascript&colon;alert(1)">y</a>`,
    `<a href=" javascript:alert(1)">x</a>`,
    `<a href="https://x" onclick="alert(1)">x</a><a href="https://x"onclick="alert(1)">y</a>`,
    `<p/onclick=alert(1)>x</p><img/src=x/${MARKER}>`,
    `<!--><img src=x ${MARKER}>-->`,
    `<!-- a --!><img src=x ${MARKER}>`,
    `<svg><p><style><img src=x ${MARKER}></style></p></svg>`,
    `<math><mtext><table><mglyph><style><img src=x ${MARKER}>`,
    `&#60;img src=x ${MARKER}&#62;`,
    `&#x3c;iframe src=/etc/os-release&#x3e;`,
    `&amp;lt;img src=x ${MARKER}&amp;gt;`,
    `<template><img src=x ${MARKER}></template>`,
    `<noscript><p title="</noscript><img src=x ${MARKER}>"></noscript>`,
    `<a href="https://x" title='"><img src=x ${MARKER}>'>x</a>`,
  ]

  it.each(payloads)('emits only allowed markup for %s', (payload) => {
    const out = sanitizePdfDescription(payload)
    expectOnlyAllowedMarkup(out)
  })

  it('keeps the text of an escaped tag as text, readable', () => {
    expect(sanitizePdfDescription('&lt;&lt;x&gt;iframe src=/etc/os-release&gt;')).toBe('&lt;iframe src=/etc/os-release&gt;')
    expect(sanitizePdfDescription(`<p>hi</p><<x>img src=x ${MARKER}>`)).toBe(`<p>hi</p>&lt;img src=x ${MARKER}&gt;`)
  })

  it('leaves a dangling tag as text, so markup appended after it stays separate', () => {
    const out = sanitizePdfDescription(`&lt;img src=x ${MARKER} `)
    expect(out).toBe(`&lt;img src=x ${MARKER}`)
    expectOnlyAllowedMarkup(`<div class="x">${out}</div>`.replace(/ class="x"/, ''))
  })

  it('balances allowed elements, so it cannot close the document\'s containers', () => {
    expect(sanitizePdfDescription('</div></div><p>x')).toBe('<p>x</p>')
    expect(sanitizePdfDescription('<table><tr><td>a</table></div>b')).toBe('<table><tr><td>a</td></tr></table>b')
    expect(sanitizePdfDescription('<b><i>x</b>y</i>')).toBe('<b><i>x</i></b>y')
  })

  it('reads attribute values decoded, and writes them escaped', () => {
    expect(sanitizePdfDescription('<a href="https://x.test/?a=1&amp;b=2">x</a>'))
      .toBe('<a href="https://x.test/?a=1&amp;b=2" rel="noopener noreferrer" target="_blank">x</a>')
    expect(sanitizePdfDescription('<a href="java&#115;cript:alert(1)">x</a>')).toBe('<a>x</a>')
  })

  it('still emits only allowed markup when its output is sanitized again', () => {
    for (const payload of payloads) {
      expectOnlyAllowedMarkup(sanitizePdfDescription(sanitizePdfDescription(payload)))
    }
  })
})
