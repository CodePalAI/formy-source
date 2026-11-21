import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { resolveTemplateDetail, templatePageTransform } from '../../lib/templates/template-detail.js'
import { applyTemplatePageOverride } from '../../lib/templates/template-page-override.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const entries = read('../../../api/resources/data/forms/templates/content-refresh-2026-11-21.json').templates

describe('the three persisted-claims pages use their actual resolution pipeline', () => {
  for (const entry of entries) {
    it(`renders qualified copy for ${entry.slug} with both API and fallback records`, () => {
      const content = read(`../../data/templates/content/${entry.slug}.json`)
      const override = entry.slug === 'rental-agreement-form-template'
        ? read(`../../data/templates/pages/${entry.slug}.json`)
        : null
      expect(isFormyOwned(content.fallback)).toBe(false)
      for (const record of [null, { ...content.fallback, ...entry.columns, slug: entry.slug }]) {
        const detail = resolveTemplateDetail(entry.slug, record, content, { transform: templatePageTransform })
        const rendered = applyTemplatePageOverride(detail, override)
        const prose = JSON.stringify({ description: rendered.description, questions: rendered.questions })
        expect(prose).not.toContain('תיפסל כראיה')
        expect(prose).not.toContain('מסלול תיעוד')
        expect(prose).not.toContain('תעודת השלמה')
        expect(prose).toContain(entry.slug === 'employment-agreement-form-template'
          ? 'אישור השלמת חתימה אלקטרונית'
          : 'קבילות')
      }
    })
  }
})
