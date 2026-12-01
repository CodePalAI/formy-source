import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { toolFunnelSteps, getToolFunnelStep } from '../../data/seo/tool-funnel.js'

/**
 * GEN-TOOLSFUNNEL. The free tools under /tools/* are product-led SEO entry points, but an
 * audit on 2026-08-15 found 13 of 17 linked to no commercial destination at all: a visitor
 * finished a calculator and the only way onward was another free tool or a blog post.
 * Three pages (firearms-documents-checklist, tax-refund-estimator, unemployment-calculator)
 * had no registration CTA anywhere on the page, so they could not produce a signup even in
 * principle.
 *
 * This suite pins the invariant that keeps that fixed: every tool page reaches a
 * commercial destination (/pricing, /features/*, /solutions/* or /compare/*) and offers a
 * signup path, either through markup of its own or through its tool-funnel entry.
 */

const root = fileURLToPath(new URL('../../', import.meta.url))
const toolsDir = join(root, 'pages/tools')

const COMMERCIAL_PATH = /\/(pricing|features\/[a-z0-9-]+|solutions\/[a-z0-9-]+|compare\/[a-z0-9-]+)/

const toolSlugs = readdirSync(toolsDir)
  .filter((file) => file.endsWith('.vue') && file !== 'index.vue')
  .map((file) => file.replace(/\.vue$/, ''))
  .sort()

const readTool = (slug: string) => readFileSync(join(toolsDir, `${slug}.vue`), 'utf8')

describe('tool funnel contract', () => {
  it('finds every tool page', () => {
    expect(toolSlugs.length).toBeGreaterThan(0)
  })

  describe.each(toolSlugs)('/tools/%s', (slug) => {
    const source = readTool(slug)
    const step = getToolFunnelStep(slug)

    it('reaches a commercial destination', () => {
      const ownLink = COMMERCIAL_PATH.test(source)
      const funnelLink = !!step && COMMERCIAL_PATH.test(step.cta.to)
      expect(
        ownLink || funnelLink,
        `/tools/${slug} links to no commercial destination. Either link one directly or add an entry to data/seo/tool-funnel.js.`
      ).toBe(true)
    })

    it('offers a signup path', () => {
      const ownCta = /const primaryCta\s*=/.test(source)
      const funnelSignup = !!step?.signup
      expect(
        ownCta || funnelSignup,
        `/tools/${slug} has no registration CTA. Add a primaryCta to the page or set "signup" on its data/seo/tool-funnel.js entry.`
      ).toBe(true)
    })

    it('renders the next-step block when it has a funnel entry', () => {
      if (!step) return
      expect(source).toContain(`<ToolsBusinessNextStep slug="${slug}" />`)
    })
  })

  describe('funnel data', () => {
    it.each(Object.keys(toolFunnelSteps))('%s points at a real commercial page', (slug) => {
      const step = toolFunnelSteps[slug as keyof typeof toolFunnelSteps]
      expect(COMMERCIAL_PATH.test(step.cta.to)).toBe(true)
      expect(step.heading.length).toBeGreaterThan(10)
      expect(step.body.length).toBeGreaterThan(60)
      expect(step.cta.label.length).toBeGreaterThan(5)
    })

    it('only describes tools that exist', () => {
      for (const slug of Object.keys(toolFunnelSteps)) {
        expect(toolSlugs, `data/seo/tool-funnel.js names /tools/${slug}, which has no page`).toContain(slug)
      }
    })

  })

})
