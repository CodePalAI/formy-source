import { describe, it, expect } from 'vitest'
import { hasFiles } from '~/composables/lib/vForm/Form.js'

/**
 * `hasFiles` decides whether a submission is sent as multipart, so it runs on
 * every submit over whatever shape the respondent's answers happen to have.
 * It used to walk that shape without remembering where it had been, which
 * turned any value that can reach itself into an unbounded recursion — the
 * submission died at the moment it was about to be sent.
 */
describe('hasFiles', () => {
  it('finds a File at the top level', () => {
    expect(hasFiles(new File(['x'], 'a.txt'))).toBe(true)
  })

  it('finds a File nested inside answers', () => {
    const file = new File(['x'], 'a.txt')
    expect(hasFiles({ name: 'ישראל', docs: { cv: file } })).toBe(true)
  })

  it('finds a File inside an array of answers', () => {
    expect(hasFiles({ uploads: [null, new File(['x'], 'a.txt')] })).toBe(true)
  })

  it('finds a Blob and a FileList-shaped value', () => {
    expect(hasFiles({ b: new Blob(['x']) })).toBe(true)
  })

  it('reports no files for ordinary answers', () => {
    expect(hasFiles({ name: 'ישראל', city: 'חיפה', agreed: true, n: 0 })).toBe(false)
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'חיפה'],
    ['a number', 0],
    ['false', false],
    ['an empty object', {}],
    ['an empty array', []],
  ])('reports no files for %s', (_label, value) => {
    expect(hasFiles(value)).toBe(false)
  })

  it('terminates on a self-referencing answer', () => {
    const answers = { name: 'ישראל' }
    answers.self = answers

    expect(() => hasFiles(answers)).not.toThrow()
    expect(hasFiles(answers)).toBe(false)
  })

  it('terminates on two answers that reference each other', () => {
    const a = { name: 'a' }
    const b = { name: 'b', a }
    a.b = b

    expect(hasFiles(a)).toBe(false)
  })

  it('still finds a File hidden behind a cycle', () => {
    const answers = { name: 'ישראל' }
    answers.self = answers
    answers.cv = new File(['x'], 'a.txt')

    expect(hasFiles(answers)).toBe(true)
  })

  it('does not mistake a repeated sibling for a cycle', () => {
    // The same object appearing twice is not a loop; the file behind the
    // second reference must still be found.
    const shared = { cv: new File(['x'], 'a.txt') }
    expect(hasFiles({ first: { plain: 1 }, second: shared, third: shared })).toBe(true)
  })
})
