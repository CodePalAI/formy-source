import { describe, it, expect } from 'vitest'
import upstreamCloneDeep from 'clone-deep'
import cloneDeep from '~/lib/cloneDeep'

/**
 * The cloner sits on the public form submit path, so these tests are written
 * in two halves: the cycle guard that is the point of the module, and a
 * parity suite pinning it to the upstream `clone-deep` it replaces. The parity
 * half is the important one — "deep-copied" versus "passed by reference" is
 * the difference between an upload arriving and an upload being replaced by an
 * empty object.
 */
describe('cloneDeep cycle guard', () => {
  it('clones a self-referencing object instead of overflowing the stack', () => {
    const node = { label: 'ישראל' }
    node.self = node

    const copy = cloneDeep(node)

    expect(copy).not.toBe(node)
    expect(copy.label).toBe('ישראל')
    expect(copy.self).toBe(copy)
  })

  it('clones a pair of objects that reference each other', () => {
    const parent = { name: 'parent' }
    const child = { name: 'child', parent }
    parent.child = child

    const copy = cloneDeep(parent)

    expect(copy.child.parent).toBe(copy)
    expect(copy.child).not.toBe(child)
  })

  it('clones an array that contains itself', () => {
    const list = ['a']
    list.push(list)

    const copy = cloneDeep(list)

    expect(copy[0]).toBe('a')
    expect(copy[1]).toBe(copy)
  })

  it('preserves shared references rather than duplicating them', () => {
    const shared = { v: 1 }
    const copy = cloneDeep({ a: shared, b: shared })

    expect(copy.a).toBe(copy.b)
    expect(copy.a).not.toBe(shared)
  })

  it('survives a cycle buried deep in an otherwise ordinary submission', () => {
    const answers = { name: 'ישראל', address: { city: 'חיפה' } }
    answers.address.owner = answers

    expect(() => cloneDeep(answers)).not.toThrow()
    expect(cloneDeep(answers).address.owner.name).toBe('ישראל')
  })

  it('leaves a null-prototype object alone, as upstream does', () => {
    const bag = Object.create(null)
    bag.city = 'חיפה'

    // `is-plain-object` rejects it for having no constructor, so both cloners
    // pass it through by reference rather than rebuilding it.
    expect(upstreamCloneDeep({ bag }).bag).toBe(bag)
    expect(cloneDeep({ bag }).bag).toBe(bag)
  })
})

describe('cloneDeep parity with clone-deep', () => {
  it('returns a File by reference so the upload still carries its bytes', () => {
    const file = new File(['hello'], 'a.txt', { type: 'text/plain' })
    const payload = { field: file }

    expect(upstreamCloneDeep(payload).field).toBe(file)
    expect(cloneDeep(payload).field).toBe(file)
  })

  it('returns a Blob by reference', () => {
    const blob = new Blob(['hello'])
    expect(cloneDeep({ b: blob }).b).toBe(blob)
  })

  it('returns a non-plain class instance by reference', () => {
    class Widget {
      constructor() {
        this.n = 1
      }
    }
    const widget = new Widget()

    expect(upstreamCloneDeep({ widget }).widget).toBe(widget)
    expect(cloneDeep({ widget }).widget).toBe(widget)
  })

  it.each([
    ['nested plain objects', { a: { b: { c: 1 } } }],
    ['arrays of objects', [{ a: 1 }, { b: [1, 2, 3] }]],
    ['mixed primitives', { s: 'x', n: 0, b: false, z: null, u: undefined }],
    ['hebrew answers', { שם: 'ישראל', ערים: ['חיפה', 'תל אביב'] }],
    ['empty shapes', { a: {}, b: [] }],
  ])('matches upstream for %s', (_label, input) => {
    expect(cloneDeep(input)).toEqual(upstreamCloneDeep(input))
    expect(cloneDeep(input)).toEqual(input)
  })

  it('deep-copies nested plain objects rather than aliasing them', () => {
    const input = { a: { b: 1 } }
    const copy = cloneDeep(input)

    copy.a.b = 2
    expect(input.a.b).toBe(1)
  })

  it('copies dates, regexps, maps and sets the way upstream does', () => {
    const date = new Date('2020-01-02T03:04:05Z')
    const re = /abc/gi
    const map = new Map([['k', 'v']])
    const set = new Set([1, 2])

    const copy = cloneDeep({ date, re, map, set })

    expect(copy.date).not.toBe(date)
    expect(copy.date.getTime()).toBe(date.getTime())
    expect(copy.re).not.toBe(re)
    expect(copy.re.source).toBe('abc')
    expect(copy.re.flags).toBe('gi')
    expect(copy.map).not.toBe(map)
    expect(copy.map.get('k')).toBe('v')
    expect(copy.set).not.toBe(set)
    expect([...copy.set]).toEqual([1, 2])
  })

  it('passes primitives straight through', () => {
    expect(cloneDeep(5)).toBe(5)
    expect(cloneDeep('חיפה')).toBe('חיפה')
    expect(cloneDeep(null)).toBe(null)
    expect(cloneDeep(undefined)).toBe(undefined)
  })

  it('still honours an explicit instanceClone function', () => {
    const marker = { replaced: true }
    expect(cloneDeep({ a: 1 }, () => marker)).toBe(marker)
  })
})
