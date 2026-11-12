import { readFileSync, readdirSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { describe, expect, it } from 'vitest'
import { useLandingContent } from '../../composables/useLandingContent.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { solutionPages } from '../../data/seo/solution-pages.js'
import { INTEGRATION_ENTRIES, INTEGRATION_GROUPS } from '../../data/integrations/directory.js'

const genericBenefit = /no[ -]?code|no credit card|free to start|(?:בלי|ללא)[^,\n]{0,30}(?:קוד|מתכנת|אשראי)|חינם להתחלה|חינמי להתחלה|התחלה חינמית|^ב?חינם$|^מסלול חינמי$|עברית|\brtl\b/i
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const pageProofs = readdirSync(new URL('../../pages/', import.meta.url), { recursive: true })
  .filter(path => path.endsWith('.vue'))
  .flatMap((path) => {
    const script = parse(read(`pages/${path}`)).descriptor.scriptSetup?.content
    const proof = script?.match(/\bconst heroProof = (?:computed\(\(\) => )?\[([\s\S]*?)\n\]/)
    return proof ? [{ path, copy: proof[1] }] : []
  })

describe('marketing benefit copy', () => {
  it('covers the public pages with standalone proof lists', () => {
    expect(pageProofs.length).toBeGreaterThan(0)
  })

  it.each(pageProofs)('$path keeps generic claims out of its proof badges', ({ copy }) => {
    expect(copy).not.toMatch(genericBenefit)
  })

  it.each([
    ...solutionPages.map(page => ({ path: `/solutions/${page.slug}`, proof: page.proof })),
    ...comparisonPages.map(page => ({ path: `/compare/${page.slug}`, proof: page.proof })),
  ])('$path retains concrete benefits instead of generic claims', ({ proof }) => {
    expect(proof.length).toBeGreaterThan(0)
    for (const benefit of proof) expect(benefit).not.toMatch(genericBenefit)
  })

  it('keeps the homepage capability strip focused on product capabilities', () => {
    const { capabilities } = useLandingContent()

    expect(capabilities.length).toBeGreaterThan(0)
    for (const capability of capabilities) {
      expect(capability.title).not.toMatch(genericBenefit)
    }
  })

  it('does not repackage generic benefits as solution statistics', () => {
    for (const page of solutionPages) {
      for (const stat of page.stats || []) {
        expect(`${stat.value} ${stat.label}`, page.slug).not.toMatch(genericBenefit)
      }
    }
  })

  it('keeps the /integrations cards focused on the connection', () => {
    for (const entry of INTEGRATION_ENTRIES) {
      for (const text of [entry.does, entry.connect, entry.limit]) expect(text, entry.id).not.toMatch(genericBenefit)
    }
    for (const group of INTEGRATION_GROUPS) {
      if (group.summary) expect(group.summary, group.id).not.toMatch(genericBenefit)
    }
  })
})
