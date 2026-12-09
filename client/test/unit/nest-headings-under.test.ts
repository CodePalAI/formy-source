import { describe, it, expect } from 'vitest'
import { nestHeadingsUnder, demoteHeadings } from '../../lib/seo/demote-headings.js'

const levels = (html: string) => (html.match(/<h[1-6](?=[\s>/])/g) ?? []).map(t => t.slice(1))

describe('nestHeadingsUnder', () => {
  it('nests content authored from <h1> one level below the host', () => {
    expect(levels(nestHeadingsUnder('<h1>A</h1><h2>B</h2><h3>C</h3>', 1))).toEqual(['h2', 'h3', 'h4'])
  })

  // The bug this function exists for. Template descriptions and CMS bodies are
  // routinely authored from <h2> down; the old fixed shift pushed those to
  // <h3>, so the page went <h1> straight to <h3>. axe flagged it as
  // heading-order on live template pages.
  it('leaves content already starting at <h2> where it is', () => {
    expect(levels(nestHeadingsUnder('<h2 id="x">A</h2><h3>B</h3>', 1))).toEqual(['h2', 'h3'])
    expect(levels(demoteHeadings('<h2 id="x">A</h2><h3>B</h3>', 1))).toEqual(['h3', 'h4'])
  })

  it('promotes content authored too deep so it does not skip a level', () => {
    expect(levels(nestHeadingsUnder('<h3>A</h3><h4>B</h4>', 1))).toEqual(['h2', 'h3'])
    expect(levels(nestHeadingsUnder('<h5>A</h5><h6>B</h6>', 1))).toEqual(['h2', 'h3'])
  })

  it('preserves the relative gaps the author wrote', () => {
    expect(levels(nestHeadingsUnder('<h2>A</h2><h4>B</h4>', 1))).toEqual(['h2', 'h4'])
  })

  it('rewrites closing tags to match their openers', () => {
    expect(nestHeadingsUnder('<h3>A</h3>', 1)).toBe('<h2>A</h2>')
    expect(nestHeadingsUnder('<h1>A</h1>', 1)).toBe('<h2>A</h2>')
  })

  it('keeps attributes, including the ids jump-links resolve against', () => {
    expect(nestHeadingsUnder('<h3 id="alpha" class="x">A</h3>', 1)).toBe('<h2 id="alpha" class="x">A</h2>')
  })

  it('caps at <h6> rather than emitting an invalid tag', () => {
    expect(levels(nestHeadingsUnder('<h1>A</h1><h6>B</h6>', 5))).toEqual(['h6', 'h6'])
  })

  it('passes through content with no headings, and empty input', () => {
    expect(nestHeadingsUnder('<p>no headings</p>', 1)).toBe('<p>no headings</p>')
    expect(nestHeadingsUnder('', 1)).toBe('')
    expect(nestHeadingsUnder(null, 1)).toBe(null)
  })

  it('is a no-op when the content is already correctly nested', () => {
    const html = '<h2>A</h2><p>x</p><h3>B</h3>'
    expect(nestHeadingsUnder(html, 1)).toBe(html)
  })
})
