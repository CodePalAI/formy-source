import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOMER_APPROVALS, tomerApprovalFor } from '../../data/seo/tomer-approvals.js'
import { approvalDigest, authoredTextExtractor, templateAuthoredText } from '../../scripts/seo/approval-digest.mjs'

// Tomer Gal's own approvals (docs/seo/decision-log/2026-11-27-authorship-narrow.md):
// a page says he approved it only while its authored text is the text he approved.

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

describe('Tomer Gal\'s approvals', () => {
  it('records each approval in the shape the note reads', () => {
    for (const [path, entry] of Object.entries(TOMER_APPROVALS)) {
      expect(path, path).toMatch(/^\/[a-z0-9/_-]+$/)
      expect(entry.kind, path).toBe('approved')
      expect(entry.scope, path).toBe('page')
      expect(entry.on, path).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(entry.commit, path).toMatch(/^[0-9a-f]{12,40}$/)
      expect(entry.digest, path).toMatch(/^sha256:[0-9a-f]{64}$/)
      expect(authoredTextExtractor(path), `${path}: its family needs an extractor`).not.toBeNull()
    }
  })

  it('matches the authored text each page shows now', () => {
    for (const [path, entry] of Object.entries(TOMER_APPROVALS)) {
      expect(approvalDigest(path), [
        `${path}: its authored text changed after Tomer Gal approved it.`,
        'Remove its entry from data/seo/tomer-approvals.js in the same commit.',
        'It comes back only with his own OK of the new text, under the new digest.',
        'An agent never refreshes a digest.',
      ].join(' ')).toBe(entry.digest)
    }
  })

  it('reads the authored text, not link targets or the related list', () => {
    const slug = 'contract-addendum-form-template'
    const file = JSON.parse(read(`data/templates/content/${slug}.json`))
    const digestOf = (data: unknown) => approvalDigest(`/templates/${slug}`, { read: () => JSON.stringify(data) })
    const base = digestOf(file)
    expect(base).toBe(approvalDigest(`/templates/${slug}`))

    const moved = structuredClone(file)
    moved.fallback.related_templates = []
    moved.he.description = moved.he.description.replace(/href="[^"]*"/, 'href="/somewhere-else"')
    expect(digestOf(moved)).toBe(base)

    const reworded = structuredClone(file)
    reworded.he.description = `${reworded.he.description} `
    expect(digestOf(reworded)).not.toBe(base)

    const trimmed = structuredClone(file)
    trimmed.fallback.questions = trimmed.fallback.questions.slice(1)
    expect(digestOf(trimmed)).not.toBe(base)

    expect(templateAuthoredText(slug).length).toBeGreaterThan(20)
  })

  it('finds a page\'s approval by its path, and nothing for any other page', () => {
    expect(tomerApprovalFor('/templates/contract-addendum-form-template/')).toBe(TOMER_APPROVALS['/templates/contract-addendum-form-template'])
    expect(tomerApprovalFor('/templates/contract-addendum-form-template?x=1')).not.toBeNull()
    expect(tomerApprovalFor('/templates/job-application-form-template')).toBeNull()
    expect(tomerApprovalFor('/')).toBeNull()
  })
})
