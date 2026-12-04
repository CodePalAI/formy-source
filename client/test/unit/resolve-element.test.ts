// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { resolveElement } from '../../lib/resolveElement.js'

const fragment = (...children: Node[]) => {
  // What Vue builds for a Fragment root: a Text anchor inserted immediately
  // before the fragment's children, which is what `$el` points at.
  const host = document.createElement('div')
  const anchor = document.createTextNode('')
  host.append(anchor, ...children)
  return anchor
}

describe('resolveElement', () => {
  it('returns an element it is handed directly', () => {
    const el = document.createElement('button')
    expect(resolveElement(el)).toBe(el)
  })

  it('unwraps a component instance whose $el is the element', () => {
    const el = document.createElement('button')
    expect(resolveElement({ $el: el })).toBe(el)
  })

  it('walks a fragment Text anchor to the element it precedes', () => {
    const el = document.createElement('button')
    const anchor = fragment(el)
    expect(anchor.nodeType).toBe(Node.TEXT_NODE)
    expect(resolveElement({ $el: anchor })).toBe(el)
  })

  it('walks a Comment anchor the same way', () => {
    const el = document.createElement('span')
    const host = document.createElement('div')
    const anchor = document.createComment('v-if')
    host.append(anchor, el)
    expect(resolveElement({ $el: anchor })).toBe(el)
  })

  it('skips text between the anchor and the first element', () => {
    const el = document.createElement('span')
    const anchor = fragment(document.createTextNode('label'), el)
    expect(resolveElement({ $el: anchor })).toBe(el)
  })

  it('returns null for an anchor with no element after it', () => {
    const anchor = fragment(document.createTextNode('only text'))
    expect(resolveElement({ $el: anchor })).toBeNull()
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a component that has not mounted', { $el: null }],
    ['a non-node value', { some: 'object' }],
    ['a string', 'button'],
  ])('returns null for %s', (_label, value) => {
    expect(resolveElement(value)).toBeNull()
  })

  it('never returns something ResizeObserver would reject', () => {
    const candidates = [
      document.createElement('div'),
      { $el: fragment(document.createElement('div')) },
      { $el: document.createTextNode('') },
      null,
      { $el: undefined },
    ]

    for (const candidate of candidates) {
      const resolved = resolveElement(candidate)
      expect(resolved === null || resolved instanceof Element).toBe(true)
    }
  })
})
