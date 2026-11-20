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
