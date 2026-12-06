import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('share page publish', () => {
  // The visibility endpoint refuses a write without the form's revision (428),
  // which left every draft published from the share page stuck as a draft.
  it('sends the form revision with the publish request', () => {
    const source = readFileSync(resolve(__dirname, '../../pages/forms/[slug]/show/share.vue'), 'utf8')
    expect(source).toMatch(/publishMutation\.mutateAsync\(\{[^}]*expectedRevision: props\.form\.definition_revision[^}]*\}\)/)
  })
})
