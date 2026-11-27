import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

/**
 * The public form's saved-draft key embeds the form's updated_at. The global
 * query default refetches on every reconnect, so a phone that dropped signal
 * mid-fill re-fetched a form that had been saved in the meantime, got a new
 * key, re-initialized on page one and showed the respondent an empty form.
 */
describe('a respondent filling a public form', () => {
  const page = read('pages/forms/[slug]/index.vue')

  it('is not re-initialized when the connection comes back', () => {
    expect(read('plugins/01.vue-query.ts')).toContain("refetchOnReconnect: 'always'")
    expect(page).toMatch(/useFormDetail\(slug, \{[\s\S]*?refetchOnReconnect: false,[\s\S]*?\}\)/)
  })
})
