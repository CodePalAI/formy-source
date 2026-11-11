import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pages = [
  'pages/features/ai-form-builder.vue',
  // The assistant's and the paper-form pages state their quotas from their data modules.
  'data/seo/ai-form-assistant.js',
  'data/seo/paper-form-to-digital.js',
].map((path) => readFileSync(resolve(__dirname, '../..', path), 'utf8'))

describe('hosted AI allowance claims', () => {
  it.each(pages)('scopes hosted quotas and explains self-hosted behavior', (source) => {
    expect(source).toContain('Formy Cloud')
    expect(source).toContain('בהתקנה עצמית')
    expect(source).toContain('תלוי בהגדרות ובספק')
  })
})
