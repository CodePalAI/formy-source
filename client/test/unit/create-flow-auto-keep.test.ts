import { describe, expect, it } from 'vitest'
import { withAutoKeep } from '~/lib/forms/createFlow.js'

/**
 * A template, starter or generated form is kept as a draft the moment the
 * editor opens it. The server only counts it as a built form, and only keeps a
 * second copy of the same start, when the create was the author's own, so the
 * editor marks the one it starts by itself.
 */
describe('withAutoKeep', () => {
  const payload = { title: 'טופס יצירת קשר', properties: [{ id: 'a', type: 'text' }] }

  it('marks the silent create the editor starts before any edit', () => {
    expect(withAutoKeep(payload, { mode: 'silent', autoKeepPending: true })).toEqual({
      ...payload,
      auto_keep: true,
    })
  })

  it('leaves an autosave after an edit as the author\'s own', () => {
    expect(withAutoKeep(payload, { mode: 'silent', autoKeepPending: false })).toBe(payload)
  })

  it('never marks a manual save or a publish', () => {
    expect(withAutoKeep(payload, { mode: 'manual', autoKeepPending: true })).toBe(payload)
    expect(withAutoKeep(payload, { mode: 'publish', autoKeepPending: true })).toBe(payload)
  })

  it('does not change the payload it was given', () => {
    withAutoKeep(payload, { mode: 'silent', autoKeepPending: true })
    expect(payload).not.toHaveProperty('auto_keep')
  })
})
