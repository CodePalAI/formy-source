import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

/**
 * The route from "where is the field ID" to "what do I do with it".
 *
 * Both halves shipped, in different files, and neither knows about the other:
 * the field settings panel links to `#automation` on the Integrations page, and
 * the section it means to land on is a `<section id="automation">` in a
 * component three directories away.
 *
 * A hash that points at nothing does not fail. It scrolls to the top of a long
 * page and leaves the reader exactly where they started — which is a fair
 * description of the conversation that prompted all of this: the same question
 * asked four times in nine minutes, answered every time with a place that did
 * not exist.
 *
 * These are source reads rather than mounts on purpose. The failure being
 * guarded is a rename during an unrelated refactor, and the mounted panel spec
 * next door already covers whether the link renders.
 */

const here = dirname(fileURLToPath(import.meta.url))
const client = resolve(here, '../..')
const read = (path: string) => readFileSync(resolve(client, path), 'utf8')

const PANEL = 'components/open/forms/fields/components/FieldOptions.vue'
const REFERENCE = 'components/pages/forms/show/FormAutomationReference.vue'
const INTEGRATIONS = 'pages/forms/[slug]/show/integrations/index.vue'

describe('getting from a field to the thing its ID is for', () => {
  it('lands the link on a section that exists', () => {
    const hash = read(PANEL).match(/hash:\s*'#([\w-]+)'/)

    expect(hash, 'the field settings panel no longer links anywhere').not.toBeNull()
    expect(read(REFERENCE)).toContain(`id="${hash![1]}"`)
  })

  it('leaves the heading clear of the sticky header it scrolls under', () => {
    // Without a scroll margin the anchor puts the section title behind the
    // fixed page header, so the reader arrives mid-paragraph and has to scroll
    // up to find out what they are looking at.
    expect(read(REFERENCE)).toMatch(/id="automation"[\s\S]{0,200}?scroll-mt-/)
  })

  it('points at a page that actually renders the reference', () => {
    // The link names a route; the route has to be the one carrying the section.
    const route = read(PANEL).match(/name:\s*'(forms-slug-show-[\w-]+)'/)

    expect(route?.[1]).toBe('forms-slug-show-integrations')
    expect(read(INTEGRATIONS)).toContain('FormAutomationReference')
  })

  it('says what the reader gets, not what the screen is called', () => {
    // "Field ID and integrations" is already the heading above it. A second
    // link repeating the noun tells someone holding a copied ID nothing about
    // whether it is worth a click.
    const he = JSON.parse(read('i18n/lang/he.json'))
    const en = JSON.parse(read('i18n/lang/en.json'))

    const hebrew = he.editor.field_panel.field_identifier_learn
    const english = en.editor.field_panel.field_identifier_learn

    expect(hebrew).toBeTruthy()
    expect(english).toBeTruthy()
    // Both name the outcome — pre-filling from a link — rather than the
    // destination screen.
    expect(hebrew).toContain('מראש')
    expect(hebrew).toContain('קישור')
    expect(english.toLowerCase()).toContain('pre-fill')
    expect(english.toLowerCase()).toContain('link')
    // Not a bare "Integrations" or "learn more".
    expect(english.toLowerCase()).not.toMatch(/^(integrations|learn more)$/)
  })
})
