import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(__dirname, '../../components/open/integrations/EmailIntegration.vue'),
  'utf8',
)
const english = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'),
)
const hebrew = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'),
)

describe('email integration mobile accessibility', () => {
  it('uses semantic controls for every click action', () => {
    const clickTags = [...source.matchAll(
      /<([A-Za-z][\w-]*)\b(?:(?!>).)*@click=/gs,
    )].map((match) => match[1])

    expect(clickTags.length).toBeGreaterThan(0)
    expect(clickTags.every((tag) => ['button', 'UButton'].includes(tag))).toBe(true)

    const nativeButtons = source.match(/<button\b[\s\S]*?<\/button>/g) ?? []
    expect(nativeButtons.length).toBeGreaterThanOrEqual(3)
    for (const button of nativeButtons) {
      expect(button).toContain('type="button"')
      expect(button).toContain('focus-visible:ring-2')
    }
  })

  it('stacks every paired settings group before the small breakpoint', () => {
    expect(source.match(/grid-cols-1/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
    expect(source.match(/sm:grid-cols-2/g)?.length ?? 0).toBeGreaterThanOrEqual(3)
    expect(source).not.toContain('grid grid-cols-2 gap-4')
  })

  it('includes the selected font in the font picker accessible name', () => {
    expect(source).toContain(
      'aria-labelledby="email-font-family-label email-font-family-value"',
    )
    expect(source).toContain('id="email-font-family-value"')
    expect(source).toContain(
      "integrationData.data.font_family || t('integrations.email.default_font')",
    )
  })

  it('only offers inline images when submission answers are visible', () => {
    expect(source).toMatch(
      /v-if="integrationData\.data\.include_submission_data"[\s\S]*?name="data\.embed_uploaded_images"/,
    )
    expect(source).toContain('embed_uploaded_images: false')
  })

  it('ships complete English and Hebrew labels and help text', () => {
    for (const locale of [english, hebrew]) {
      const fields = locale.integrations.email.fields
      expect(fields.embed_uploaded_images_label).toBeTruthy()
      expect(fields.embed_uploaded_images_help).toBeTruthy()
    }

    expect(hebrew.integrations.email.fields.embed_uploaded_images_help)
      .toContain('\u2066PDF\u2069')
  })
})
