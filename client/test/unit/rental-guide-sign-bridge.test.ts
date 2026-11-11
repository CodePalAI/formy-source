import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { normalizeSignupRef } from '../../lib/auth/signup-ref.js'
import { getTemplatePageFallback, localCatalogRecords, ownTemplateContentHe } from '../support/template-content.js'
import {
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_SIGN_REFS,
  RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG,
  RENTAL_EXTENSION_WORD_DOWNLOAD_NAME,
  RENTAL_EXTENSION_WORD_PATH,
  SHARED_CLOSING_CLAUSES,
  SHARED_SECURITIES_CLAUSE,
  buildBlankWordFile,
  buildClauses,
  emptyForm,
  rentalExtensionSignLink,
} from '../../data/seo/rental-extension-appendix.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const template = getTemplatePageFallback(RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG)
const properties = template.structure.properties
const field = (id: string) => properties.find((property: { id: string }) => property.id === id)

describe('rental guide → signed addendum bridge', () => {
  it('records every sign-digitally ref as itself, not as other_recorded', () => {
    for (const ref of Object.values(RENTAL_EXTENSION_SIGN_REFS)) {
      expect(normalizeSignupRef(ref)).toBe(ref)
    }
    // The ticket's literal `rental_guide` is outside the server allowlist families.
    expect(normalizeSignupRef('rental_guide')).toBeNull()
    expect(new Set(Object.values(RENTAL_EXTENSION_SIGN_REFS)).size).toBe(Object.keys(RENTAL_EXTENSION_SIGN_REFS).length)
  })

  it('links to the template with a clean URL and the ref in history state', () => {
    expect(rentalExtensionSignLink(RENTAL_EXTENSION_SIGN_REFS.hero)).toEqual({
      path: '/templates/rental-extension-addendum-form-template',
      state: { ref: 'blog_rental_guide_sign' },
    })
  })

  it('ships the blank Word file exactly as the generator would save it', () => {
    expect(RENTAL_EXTENSION_WORD_PATH).toMatch(/^\/files\/[a-z0-9-]+\.doc$/)
    expect(RENTAL_EXTENSION_WORD_DOWNLOAD_NAME).toMatch(/\.doc$/)
    expect(read(`public${RENTAL_EXTENSION_WORD_PATH}`)).toBe(buildBlankWordFile())
    expect(buildBlankWordFile()).toContain('lang="he" dir="rtl"')
  })

  it('is a public local template, seeded for the API and listed in the content file', () => {
    expect(template.publicly_listed).toBe(true)
    expect(template.download_url).toBe(RENTAL_EXTENSION_PDF_PATH)
    expect(localCatalogRecords().map(row => row.slug)).toContain(RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG)
    expect(ownTemplateContentHe[RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG].structure).toEqual(template.structure)
    expect(read('../api/database/migrations/2026_10_10_100000_seed_rental_extension_addendum_template.php'))
      .toContain(`'--only' => '${RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG}'`)
  })

  it('signs the same clauses the free generator downloads, and shows the binding ones to the tenant', () => {
    const terms = field('rental-extension-terms').content
    const closing = field('rental-extension-closing-terms')
    const generatorClauses = buildClauses(emptyForm())
    // A signing-round participant only sees answered fields, never nf-text blocks
    // (ParticipantSigningController::document), so the closing clauses are a required
    // checkbox label the tenant sees answered on their signing page.
    expect(closing).toMatchObject({ type: 'checkbox', required: true })
    for (const clause of SHARED_CLOSING_CLAUSES) {
      expect(generatorClauses).toContain(clause)
      expect(closing.name).toContain(clause)
      expect(terms).not.toContain(clause)
    }
    expect(generatorClauses).toContain(SHARED_SECURITIES_CLAUSE)
    expect(terms).toContain(SHARED_SECURITIES_CLAUSE)
    // Copy must not promise the tenant reads the numbered clauses on the signing page.
    expect(template.description).not.toContain('כך שגם השוכר קורא אותם')
    expect(template.description).toContain('אבל לא את שאר נוסח הסעיפים')
  })

  it('keeps the landlord-first signing configuration documented in rental-signing-workflow', () => {
    const signatures = properties.filter((property: { type: string }) => property.type === 'signature')
    expect(signatures.map((property: { id: string }) => property.id)).toEqual(['rental-extension-landlord-signature'])
    expect(signatures[0].required).toBe(true)
    expect(field('rental-extension-tenant-email')).toMatchObject({ type: 'email', required: true })
    expect(template.structure.signing_flow_enabled).toBeUndefined()
    expect(template.structure.auto_save).toBe(false)
    expect(template.structure.enable_partial_submissions).toBe(false)
    // A tenant step is configured by the owner; the copy must say so rather than imply it is automatic.
    expect(template.description).toContain('בלי השלב הזה השוכר לא מקבל בקשת חתימה')
    expect(template.structure.submitted_text).toContain('אם הוגדר שלב חתימה לשוכר')
  })

  it('makes no certified-signature or blanket validity claim', () => {
    const copy = JSON.stringify(template)
    // The only mention of the certified tier is the denial.
    expect(copy.split('מאושרת').length).toBe(copy.split('אינה מנפיקה חתימה אלקטרונית מאושרת').length)
    expect(copy).toContain('אינה מנפיקה חתימה אלקטרונית מאושרת')
    expect(copy).not.toContain('קביל')
    expect(copy).not.toMatch(/חינם להתחלה|בלי כרטיס אשראי/)
  })
})
