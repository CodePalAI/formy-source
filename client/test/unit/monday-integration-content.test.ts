import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

// /features/monday-integration merged into the monday guide on 26 Nov 2026
// (the 4 Nov helpful content verdict); monday-integration-guide.spec.ts covers
// the guide. The intake readiness record stays.
describe('Monday intake: truthful intermediary readiness, not provider proof', () => {
  it('documents the provider gate without executable external mutations', () => {
    const docs = read('../../../docs/integrations/monday-intake-readiness.mdx')
    expect(docs).toContain('not a provider-tested')
    expect(docs).toContain('cannot establish provider credentials')
    expect(docs).toContain('two independent synthetic')
    expect(docs).toContain('without an onward signing flow')
    expect(docs).toContain('expires after 30 minutes')
    expect(docs).toContain('not just its ID')
    expect(docs).not.toMatch(/```|curl -X|fetch\(/)
  })
})
